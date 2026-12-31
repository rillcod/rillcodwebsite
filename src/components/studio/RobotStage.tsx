'use client';

import { useEffect, useMemo, useState } from 'react';
import { robotFloor, robotPath, type RobotOrder } from '@/lib/lab/robot';

/** The robot does what the program said, one order at a time, and draws as it goes. */
export function RobotStage({ orders }: { orders: RobotOrder[] }) {
  const spots = useMemo(() => robotPath(orders), [orders]);
  const floor = useMemo(() => robotFloor(spots), [spots]);
  const last = spots.length - 1;
  const [at, setAt] = useState(0);
  // However long the program is, the whole drive takes a few seconds.
  const pace = Math.max(30, Math.min(450, 6000 / Math.max(1, last)));
  useEffect(() => { if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) setAt(last); }, [last]);
  useEffect(() => {
    if (at >= last) return;
    const timer = setTimeout(() => setAt((now) => now + 1), pace);
    return () => clearTimeout(timer);
  }, [at, last, pace]);
  const here = spots[Math.min(at, last)];
  if (!orders.length) return <p className="rounded-xl border border-border bg-muted/40 p-4 text-sm text-muted-foreground">The robot has no orders yet. Try robot.forward(100).</p>;
  return (
    <div className="space-y-2">
      <svg viewBox={`${floor.x} ${floor.y} ${floor.size} ${floor.size}`} role="img" aria-label={`The robot follows ${last} orders`} className="mx-auto aspect-square w-full max-w-md rounded-xl border border-border bg-white">
        <defs><pattern id="floor" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M40 0H0V40" fill="none" stroke="#e2e8f0" strokeWidth="1" /></pattern></defs>
        <rect x={floor.x} y={floor.y} width={floor.size} height={floor.size} fill="url(#floor)" />
        {spots.slice(1, at + 1).map((spot, i) => spot.line && <line key={i} x1={spot.line.x1} y1={spot.line.y1} x2={spot.line.x2} y2={spot.line.y2} stroke={spot.line.color} strokeWidth={floor.size / 90} strokeLinecap="round" />)}
        <g style={{ transform: `translate(${here.x}px, ${here.y}px) rotate(${here.angle}deg)`, transition: `transform ${pace}ms linear` }}>
          <g transform={`scale(${floor.size / 420})`}>
            <rect x="-22" y="-22" width="8" height="12" rx="3" fill="#0f172a" /><rect x="-22" y="10" width="8" height="12" rx="3" fill="#0f172a" /><rect x="6" y="-22" width="8" height="12" rx="3" fill="#0f172a" /><rect x="6" y="10" width="8" height="12" rx="3" fill="#0f172a" />
            <rect x="-24" y="-16" width="44" height="32" rx="9" fill="#2563eb" stroke="#1e3a8a" strokeWidth="2" /><circle cx="11" cy="-6" r="4" fill="#fff" /><circle cx="11" cy="6" r="4" fill="#fff" />
          </g>
        </g>
      </svg>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => setAt(at >= last ? 0 : last)} className="min-h-11 rounded-lg border border-border bg-card px-4 text-sm font-semibold">{at >= last ? 'Watch again' : 'Go to the end'}</button>
        <span className="text-sm tabular-nums text-muted-foreground">Order {at} of {last}</span>
      </div>
    </div>
  );
}
