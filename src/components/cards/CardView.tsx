'use client';

import { useEffect, useRef, useState } from 'react';
import { buildBulkPrintHtml, cardSheet, type CardConfig, type CardHolder } from '@/lib/cards/printCard';

const PX = 96 / 25.4;

/** One card on the screen, drawn by the printer itself, so what is seen is what comes out on paper. */
export function CardView({ holder, design, zoom = 1 }: {
  holder: CardHolder;
  design: CardConfig;
  /** 1 is the real size. A narrow screen always shows the whole card. */
  zoom?: number;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(0);
  const [html, setHtml] = useState('');
  const { width, height } = cardSheet(design, { fixedSize: true });
  const [w, h] = [width * PX, height * PX];

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const watch = new ResizeObserver(([one]) => setRoom(one.contentRect.width));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  useEffect(() => {
    let on = true;
    const wait = window.setTimeout(() => {
      buildBulkPrintHtml([holder], design, window.location.origin, { fixedSize: true, qrHint: 'Scan to verify', look: 'card' }).then((page) => { if (on) setHtml(page); }, () => { if (on) setHtml(''); });
    }, 120);
    return () => { on = false; window.clearTimeout(wait); };
  }, [holder, design]);

  const scale = Math.min(zoom, room ? room / w : 1);
  return (
    <div ref={box} className="w-full">
      <div className="mx-auto overflow-hidden bg-white shadow-lg ring-1 ring-black/10" style={{ width: w * scale, height: h * scale }}>
        {html && <iframe title={`Card of ${holder.full_name}`} srcDoc={html} scrolling="no" tabIndex={-1} style={{ width: w, height: h, border: 0, display: 'block', transform: `scale(${scale})`, transformOrigin: 'top left' }} />}
      </div>
    </div>
  );
}
