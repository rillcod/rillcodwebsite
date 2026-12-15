'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * ScaledIframePreview
 * Renders arbitrary HTML inside an iframe that is auto-scaled to fit the
 * container width. Used by the builders to show a pixel-accurate live preview
 * of the printable document while the user edits the form.
 *
 * - Mobile-friendly: scales to any container width.
 * - Auto-heights the iframe based on the document's actual body height.
 * - Document background stays white so the preview looks like real paper even
 *   on a dark theme.
 */
export function ScaledIframePreview({
  html,
  srcUrl,
  label,
  baseWidth = 900,
  minHeight = 1100,
}: {
  html?: string;
  srcUrl?: string;
  label: string;
  baseWidth?: number;
  minHeight?: number;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const iframeElRef = useRef<HTMLIFrameElement>(null);
  const [fitScale, setFitScale] = useState(0.42);
  const [zoomMode, setZoomMode] = useState<'fit' | 'custom'>('fit');
  const [customScale, setCustomScale] = useState(0.85);
  const [height, setHeight] = useState(minHeight);

  const measureIframeHeight = () => {
    try {
      const doc = iframeElRef.current?.contentDocument;
      if (!doc) return;
      const h = Math.max(
        doc.body?.scrollHeight || 0,
        doc.body?.offsetHeight || 0,
        doc.documentElement?.scrollHeight || 0,
        doc.documentElement?.offsetHeight || 0,
      );
      if (h > 100) setHeight(h + 48);
    } catch {
      /* cross-origin — keep current height */
    }
  };

  // Keep the last measured height while HTML refreshes (no collapse-to-minHeight flicker on live edits)
  useEffect(() => {
    const t1 = setTimeout(measureIframeHeight, 120);
    const t2 = setTimeout(measureIframeHeight, 450);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [html, srcUrl]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      // offsetWidth is unaffected by the inner scrollbar appearing/disappearing, so the scale can't oscillate (44% glitch)
      const w = el.offsetWidth;
      if (w <= 0) return;
      const next = Math.round(Math.min(1, Math.max(0.28, (w - 8) / baseWidth)) * 100) / 100;
      setFitScale((prev) => (Math.abs(prev - next) < 0.015 ? prev : next));
    };
    update();
    const ro = new ResizeObserver(() => requestAnimationFrame(update));
    ro.observe(el);
    return () => ro.disconnect();
  }, [baseWidth]);

  const activeScale = zoomMode === 'fit' ? fitScale : customScale;
  const scaledW = Math.round(baseWidth * activeScale);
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
              width: baseWidth,
              height,
              transformOrigin: 'top left',
              transform: `scale(${activeScale})`,
            }}
          >
            <iframe
              ref={iframeElRef}
              {...(srcUrl ? { src: srcUrl } : { srcDoc: html || '' })}
              title={label}
              style={{ width: baseWidth, height, border: 'none', display: 'block', background: '#ffffff' }}
              onLoad={() => {
                measureIframeHeight();
                setTimeout(measureIframeHeight, 150);
                setTimeout(measureIframeHeight, 500);
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

export default ScaledIframePreview;
