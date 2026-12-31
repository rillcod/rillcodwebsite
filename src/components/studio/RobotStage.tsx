'use client';

import { useEffect, useMemo, useState } from 'react';
import { robotFloor, robotPath, starsReached, type RobotOrder } from '@/lib/lab/robot';

const STAR = 'M0-13 3.8-4.4 13-4 5.8 2 8.2 11 0 6-8.2 11-5.8 2-13-4-3.8-4.4Z';

/**
 * The robot does what the program said, one order at a time, and draws as it goes. With `upTo` it
 * stands still where the program had got to, for "Step by step".
 */
export function RobotStage({ orders, goals = [], upTo }: { orders: RobotOrder[]; goals?: ReadonlyArray<readonly [number, number]>; upTo?: number }) {
  const spots = useMemo(() => robotPath(orders), [orders]);
  const floor = useMemo(() => robotFloor(spots, goals), [spots, goals]);
  const last = spots.length - 1, held = upTo != null;
  const [moving, setAt] = useState(0);
  const at = Math.min(last, upTo ?? moving);
  // However long the program is, the whole drive takes a few seconds.
  const pace = held ? 400 : Math.max(30, Math.min(450, 6000 / Math.max(1, last)));
  useEffect(() => { if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) setAt(last); }, [last]);
  useEffect(() => {
    if (held || moving >= last) return;
    const timer = setTimeout(() => setAt((now) => now + 1), pace);
    return () => clearTimeout(timer);
  }, [held, moving, last, pace]);
  const here = spots[at], got = useMemo(() => starsReached(spots, goals, at), [spots, goals, at]), found = got.filter(Boolean).length;
  if (!orders.length && !goals.length) return <p className="rounded-xl border border-border bg-muted/40 p-4 text-sm text-muted-foreground">The robot has no orders yet. Try robot.forward(100).</p>;
  const scale = floor.size / 420;
  return (
    <div className="space-y-2">
      <svg viewBox={`${floor.x} ${floor.y} ${floor.size} ${floor.size}`} role="img" aria-label={`The robot has done ${at} of ${last} orders${goals.length ? ` and has ${found} of ${goals.length} stars` : ''}`} className={`mx-auto aspect-square w-full rounded-xl border border-border bg-white ${held ? 'max-w-xs' : 'max-w-md'}`}>
        <defs><pattern id="floor" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M40 0H0V40" fill="none" stroke="#e2e8f0" strokeWidth="1" /></pattern></defs>
        <rect x={floor.x} y={floor.y} width={floor.size} height={floor.size} fill="url(#floor)" />
        {spots.slice(1, at + 1).map((spot, i) => spot.line && <line key={i} x1={spot.line.x1} y1={spot.line.y1} x2={spot.line.x2 + (spot.line.x1 === spot.line.x2 && spot.line.y1 === spot.line.y2 ? 0.01 : 0)} y2={spot.line.y2} stroke={spot.line.color} strokeWidth={spot.line.width ?? floor.size / 90} strokeLinecap="round" />)}
        {goals.map(([x, y], i) => <g key={i} transform={`translate(${x} ${y}) scale(${scale * (got[i] ? 1.35 : 1.1)})`}><path d={STAR} fill={got[i] ? '#f59e0b' : '#fef3c7'} stroke="#b45309" strokeWidth="1.5" /></g>)}
        <g style={{ transform: `translate(${here.x}px, ${here.y}px) rotate(${here.angle}deg)`, transition: `transform ${pace}ms linear` }}>
          <g transform={`scale(${scale})`}>
            <rect x="-22" y="-22" width="8" height="12" rx="3" fill="#0f172a" /><rect x="-22" y="10" width="8" height="12" rx="3" fill="#0f172a" /><rect x="6" y="-22" width="8" height="12" rx="3" fill="#0f172a" /><rect x="6" y="10" width="8" height="12" rx="3" fill="#0f172a" />
            <rect x="-24" y="-16" width="44" height="32" rx="9" fill="#2563eb" stroke="#1e3a8a" strokeWidth="2" /><circle cx="11" cy="-6" r="4" fill="#fff" /><circle cx="11" cy="6" r="4" fill="#fff" />
          </g>
        </g>
        {here.say && <text x={here.x} y={here.y - 34 * scale} textAnchor="middle" fontSize={18 * scale} fontWeight="700" fill="#0f172a" stroke="#fff" strokeWidth={5 * scale} paintOrder="stroke">{here.say}</text>}
      </svg>
      {goals.length > 0 && <p role="status" className="text-center text-sm font-bold">{found === goals.length ? 'All the stars! Well done.' : `${found} of ${goals.length} stars`}</p>}
      {!held && (
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={() => setAt(at >= last ? 0 : last)} className="min-h-11 rounded-lg border border-border bg-card px-4 text-sm font-semibold">{at >= last ? 'Watch again' : 'Go to the end'}</button>
          <span className="text-sm tabular-nums text-muted-foreground">Order {at} of {last}</span>
        </div>
      )}
    </div>
  );
}
