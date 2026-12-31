import type { ReactNode } from 'react';

/** A character: drawn round its middle, facing right. `reach` is how far it touches from there. */
type Look = { name: string; reach: number; costumes: number; draw: (costume: number) => ReactNode };
const SKIN = '#8d5524', INK = '#1f2937';

/** A child who walks: the legs and arms swap in the second costume. */
const child = (shirt: string, hair: ReactNode, bottom: string) => function drawChild(c: number) {
  const step = c % 2 ? 7 : -7;
  return (
    <>
      <g stroke={SKIN} strokeWidth="6" strokeLinecap="round"><path d={`M-5 20L${-5 - step} 38`} /><path d={`M5 20L${5 + step} 38`} /></g>
      <g stroke={INK} strokeWidth="7" strokeLinecap="round"><path d={`M${-5 - step} 39h6`} /><path d={`M${5 + step} 39h6`} /></g>
      <path d={`M-10 2L${-16 - step / 2} 16`} stroke={SKIN} strokeWidth="5" strokeLinecap="round" />
      <path d="M-11 -3H11L13 23H-13Z" fill={shirt} /><path d="M-13 14H13L14 24H-14Z" fill={bottom} />
      <path d={`M10 2L${17 + step / 2} 15`} stroke={SKIN} strokeWidth="5" strokeLinecap="round" />
      {hair}<circle cy="-19" r="14" fill={SKIN} />
      <path d="M-14 -21C-13 -36 13 -36 14 -21C6 -28 -6 -28 -14 -21Z" fill={INK} />
      <circle cx="4" cy="-19" r="2.2" fill="#fff" /><circle cx="10" cy="-19" r="2" fill="#fff" /><circle cx="4.6" cy="-19" r="1.3" fill={INK} /><circle cx="10.5" cy="-19" r="1.2" fill={INK} />
      <path d="M3 -12Q8 -8 11 -13" stroke="#fff" strokeWidth="2" fill="none" strokeLinecap="round" />
    </>
  );
};

export const LOOKS: Record<string, Look> = {
  robot: { name: 'Robot', reach: 27, costumes: 2, draw: (c) => (
    <>
      <path d="M0 -26V-36" stroke={INK} strokeWidth="3" /><circle cy="-37" r="4" fill={c % 2 ? '#f59e0b' : '#22c55e'} />
      <rect x="-25" y="-26" width="50" height="38" rx="11" fill="#2563eb" /><rect x="-13" y="-19" width="34" height="21" rx="7" fill="#e0f2fe" />
      <circle cx="-2" cy="-9" r="4" fill={INK} /><circle cx="12" cy="-9" r="4" fill={INK} /><circle cx="-1" cy="-10" r="1.3" fill="#fff" /><circle cx="13" cy="-10" r="1.3" fill="#fff" />
      <rect x="-17" y="14" width="34" height="10" rx="4" fill="#1e40af" />
      <g fill={INK}><circle cx={c % 2 ? -11 : -8} cy="28" r="7" /><circle cx={c % 2 ? 11 : 14} cy="28" r="7" /></g><path d="M-25 -8h-8M25 -8h6" stroke="#1e40af" strokeWidth="5" strokeLinecap="round" />
    </>) },
  girl: { name: 'Girl', reach: 27, costumes: 2, draw: child('#f59e0b', <><circle cx="-13" cy="-29" r="8" fill={INK} /><circle cx="11" cy="-33" r="8" fill={INK} /></>, '#be185d') },
  boy: { name: 'Boy', reach: 27, costumes: 2, draw: child('#16a34a', null, '#1e3a8a') },
  cat: { name: 'Cat', reach: 28, costumes: 2, draw: (c) => (
    <>
      <path d={c % 2 ? 'M-24 4C-42 2 -40 -18 -32 -22' : 'M-24 4C-44 8 -46 -8 -40 -14'} stroke="#7c5a3a" strokeWidth="6" fill="none" strokeLinecap="round" />
      <g stroke="#5f432a" strokeWidth="7" strokeLinecap="round"><path d={c % 2 ? 'M-15 14L-22 28' : 'M-15 14L-10 28'} /><path d={c % 2 ? 'M8 14L14 28' : 'M8 14L3 28'} /></g>
      <ellipse cx="-4" cy="6" rx="23" ry="14" fill="#a97a4f" /><path d="M-14 -7v12M-6 -8v12M2 -7v11" stroke="#7c5a3a" strokeWidth="3" strokeLinecap="round" />
      <path d="M8 -20L10 -36L20 -26ZM24 -26L33 -35L34 -19Z" fill="#7c5a3a" /><circle cx="21" cy="-13" r="15" fill="#b98757" />
      <circle cx="17" cy="-15" r="3.4" fill="#fef08a" /><circle cx="28" cy="-15" r="3.4" fill="#fef08a" /><circle cx="18" cy="-15" r="1.8" fill={INK} /><circle cx="29" cy="-15" r="1.8" fill={INK} />
      <path d="M21 -8h5l-2.5 3z" fill="#f9a8d4" /><path d="M12 -8L3 -10M12 -5L3 -4" stroke="#fff" strokeWidth="1.4" />
    </>) },
  dog: { name: 'Dog', reach: 28, costumes: 2, draw: (c) => (
    <>
      <path d={c % 2 ? 'M-24 0L-36 -14' : 'M-24 0L-38 -4'} stroke="#d6a25e" strokeWidth="6" strokeLinecap="round" />
      <g stroke="#c08a45" strokeWidth="7" strokeLinecap="round"><path d={c % 2 ? 'M-17 14L-24 29' : 'M-17 14L-12 29'} /><path d={c % 2 ? 'M7 14L13 29' : 'M7 14L2 29'} /></g>
      <ellipse cx="-5" cy="5" rx="23" ry="13" fill="#e7b974" /><circle cx="20" cy="-13" r="14" fill="#e7b974" /><ellipse cx="31" cy="-8" rx="9" ry="6.5" fill="#f5deb3" /><circle cx="38" cy="-10" r="3.3" fill={INK} />
      <path d="M9 -24C0 -22 2 -4 9 -4C13 -10 13 -18 9 -24Z" fill="#a86f2d" /><circle cx="22" cy="-16" r="2.6" fill={INK} />{c % 2 === 0 && <path d="M30 -3q3 8 6 0z" fill="#f43f5e" />}
    </>) },
  goat: { name: 'Goat', reach: 28, costumes: 2, draw: (c) => (
    <>
      <g stroke="#57534e" strokeWidth="6" strokeLinecap="round"><path d={c % 2 ? 'M-16 12L-22 30' : 'M-16 12L-12 30'} /><path d={c % 2 ? 'M8 12L13 30' : 'M8 12L4 30'} /></g>
      <ellipse cx="-4" cy="4" rx="24" ry="14" fill="#f5f5f4" stroke="#a8a29e" strokeWidth="2" /><path d="M-27 -2l-7 -6" stroke="#a8a29e" strokeWidth="6" strokeLinecap="round" />
      <path d="M17 -24C14 -38 6 -38 4 -34M24 -24C24 -38 16 -42 12 -40" stroke="#78716c" strokeWidth="4" fill="none" strokeLinecap="round" />
      <path d="M12 -24H27L36 -8C34 -2 26 -2 23 -4L12 -8Z" fill="#fafaf9" stroke="#a8a29e" strokeWidth="2" /><circle cx="24" cy="-16" r="2.6" fill={INK} /><path d="M26 -2l2 10 4 -10z" fill="#a8a29e" />
    </>) },
  bird: { name: 'Bird', reach: 22, costumes: 2, draw: (c) => (
    <>
      <path d="M-20 2L-36 -5L-34 9Z" fill="#0284c7" /><ellipse rx="22" ry="16" fill="#38bdf8" /><ellipse cx="4" cy="6" rx="13" ry="8" fill="#e0f2fe" />
      <path d={c % 2 ? 'M-8 -3C-14 -30 8 -32 8 -3Z' : 'M-9 0C-14 26 8 28 8 0Z'} fill="#0369a1" />
      <circle cx="13" cy="-6" r="4" fill="#fff" /><circle cx="14" cy="-6" r="2" fill={INK} /><path d="M20 -4L34 1L20 5Z" fill="#f59e0b" />
    </>) },
  butterfly: { name: 'Butterfly', reach: 22, costumes: 2, draw: (c) => (
    <g transform="rotate(90)"><g transform={`scale(${c % 2 ? 1 : 0.45} 1)`}><path d="M0 0C-10 -34 -38 -26 -30 -4C-28 4 -10 6 0 0ZM0 0C10 -34 38 -26 30 -4C28 4 10 6 0 0Z" fill="#f97316" stroke={INK} strokeWidth="2.5" /><path d="M0 0C-10 4 -28 8 -22 22C-14 32 -2 16 0 4ZM0 0C10 4 28 8 22 22C14 32 2 16 0 4Z" fill="#fbbf24" stroke={INK} strokeWidth="2.5" /><circle cx="-20" cy="-12" r="4" fill="#fff" /><circle cx="20" cy="-12" r="4" fill="#fff" /></g><rect x="-3" y="-16" width="6" height="36" rx="3" fill={INK} /><path d="M-1 -15L-8 -26M1 -15L8 -26" stroke={INK} strokeWidth="2" /></g>) },
  fish: { name: 'Fish', reach: 24, costumes: 2, draw: (c) => (
    <><path d={c % 2 ? 'M-18 0L-38 -14L-33 0L-38 14Z' : 'M-18 0L-36 -8L-32 3L-34 17Z'} fill="#ea580c" /><path d="M-4 -14C-2 -28 14 -24 12 -12Z" fill="#ea580c" /><ellipse rx="26" ry="17" fill="#fb923c" /><path d="M-4 -16C2 -6 2 6 -4 16M-13 -13C-8 -5 -8 5 -13 13" stroke="#fff7ed" strokeWidth="4" fill="none" /><circle cx="15" cy="-4" r="4.5" fill="#fff" /><circle cx="16" cy="-4" r="2.3" fill={INK} /><path d="M20 6q-5 4 -8 1" stroke={INK} strokeWidth="2" fill="none" /></>) },
  shark: { name: 'Shark', reach: 34, costumes: 2, draw: (c) => (
    <><path d="M-30 0L-50 -18L-44 0L-50 14Z" fill="#475569" /><path d="M-6 -14L0 -34L12 -13Z" fill="#475569" /><path d="M-34 0C-20 -22 24 -22 44 -3C24 20 -18 18 -34 0Z" fill="#64748b" /><path d="M-24 6C-8 16 22 15 38 2C20 6 -8 8 -24 6Z" fill="#e2e8f0" /><circle cx="26" cy="-7" r="2.6" fill={INK} />{c % 2 ? <path d="M22 5L40 1L30 9Z" fill="#fff" stroke={INK} strokeWidth="1.5" /> : <path d="M20 4L42 -2L28 18Z" fill="#7f1d1d" stroke={INK} strokeWidth="1.5" />}</>) },
  ball: { name: 'Ball', reach: 20, costumes: 1, draw: () => (<><circle r="20" fill="#fff" stroke={INK} strokeWidth="2.5" /><path d="M0 -8L8 -2L5 7H-5L-8 -2Z" fill={INK} /><path d="M0 -8V-19M8 -2L18 -7M5 7L12 16M-5 7L-12 16M-8 -2L-18 -7" stroke={INK} strokeWidth="2.5" /></>) },
  car: { name: 'Car', reach: 28, costumes: 2, draw: (c) => (<><path d="M-20 -6L-12 -21H11L21 -6Z" fill="#fca5a5" /><path d="M-13 -7L-8 -17H-2V-7ZM2 -7V-17H9L15 -7Z" fill="#e0f2fe" /><rect x="-34" y="-7" width="68" height="17" rx="6" fill="#dc2626" /><rect x="29" y="-3" width="6" height="6" rx="2" fill="#fde047" />{[-18, 18].map((x) => <g key={x} transform={`translate(${x} 11) rotate(${c % 2 ? 0 : 45})`}><circle r="8.5" fill={INK} /><path d="M-5 0H5M0 -5V5" stroke="#cbd5e1" strokeWidth="2.5" /></g>)}</>) },
  keke: { name: 'Keke', reach: 28, costumes: 2, draw: (c) => (<><path d="M-28 6V-26C-28 -31 8 -32 16 -24L24 -6L32 0V8H-28Z" fill="#facc15" stroke="#a16207" strokeWidth="2" /><path d="M-22 -22H-4V-6H-22ZM1 -22H10L18 -6H1Z" fill="#e0f2fe" /><path d="M-28 0H32" stroke="#15803d" strokeWidth="4" />{[-16, 24].map((x) => <g key={x} transform={`translate(${x} 12) rotate(${c % 2 ? 0 : 45})`}><circle r="8" fill={INK} /><path d="M-5 0H5M0 -5V5" stroke="#cbd5e1" strokeWidth="2.5" /></g>)}</>) },
  rocket: { name: 'Rocket', reach: 24, costumes: 2, draw: (c) => (<><path d={c % 2 ? 'M-24 -7L-46 0L-24 7Z' : 'M-24 -7L-36 0L-24 7Z'} fill="#f97316" /><path d="M-24 -4L-34 0L-24 4Z" fill="#fde047" /><path d="M-18 -9L-28 -21L-5 -11ZM-18 9L-28 21L-5 11Z" fill="#dc2626" /><path d="M-24 -11H8C24 -11 34 0 34 0C34 0 24 11 8 11H-24Z" fill="#f1f5f9" stroke="#64748b" strokeWidth="2" /><circle cx="8" r="6" fill="#38bdf8" stroke="#475569" strokeWidth="2" /></>) },
  star: { name: 'Star', reach: 20, costumes: 2, draw: (c) => <path d="M0 -24L7 -8L24 -7L11 4L15 21L0 12L-15 21L-11 4L-24 -7L-7 -8Z" fill={c % 2 ? '#facc15' : '#fef08a'} stroke="#ca8a04" strokeWidth="2.5" strokeLinejoin="round" /> },
  mango: { name: 'Mango', reach: 19, costumes: 1, draw: () => (<><path d="M-15 -7C-10 -22 12 -20 17 -4C22 13 5 23 -8 18C-20 13 -20 3 -15 -7Z" fill="#fbbf24" /><path d="M-15 -7C-8 -19 8 -18 14 -8C4 -13 -6 -10 -15 -7Z" fill="#ef4444" opacity=".7" /><path d="M-3 -17V-24" stroke="#78350f" strokeWidth="3" strokeLinecap="round" /><path d="M-2 -23C5 -32 15 -28 17 -24C10 -20 3 -20 -2 -23Z" fill="#16a34a" /></>) },
  coin: { name: 'Coin', reach: 17, costumes: 2, draw: (c) => (<g transform={`scale(${c % 2 ? 1 : 0.35} 1)`}><circle r="17" fill="#facc15" stroke="#ca8a04" strokeWidth="3" /><path d="M-5 8V-8L5 8V-8M-8 -2H8M-8 3H8" stroke="#854d0e" strokeWidth="2.2" fill="none" /></g>) },
  basket: { name: 'Basket', reach: 30, costumes: 1, draw: () => (<><path d="M-24 -9C-22 -36 22 -36 24 -9" stroke="#92400e" strokeWidth="5" fill="none" /><path d="M-32 -9H32L23 20H-23Z" fill="#d97706" stroke="#92400e" strokeWidth="2.5" /><path d="M-30 -1H30M-27 8H27M-14 -9L-11 20M0 -9V20M14 -9L11 20" stroke="#92400e" strokeWidth="2" /></>) },
  paddle: { name: 'Paddle', reach: 34, costumes: 1, draw: () => <rect x="-38" y="-7" width="76" height="14" rx="7" fill="#7c3aed" stroke="#4c1d95" strokeWidth="2.5" /> },
  monster: { name: 'Monster', reach: 27, costumes: 2, draw: (c) => (<><path d={c % 2 ? 'M-26 26V-4C-26 -36 26 -36 26 -4V26L15 17L6 26L-4 17L-14 26L-20 18Z' : 'M-26 22V-4C-26 -36 26 -36 26 -4V22L18 28L8 18L-2 28L-12 18L-20 28Z'} fill="#7c3aed" /><path d="M-14 -24L-20 -36L-7 -28ZM14 -24L20 -36L7 -28Z" fill="#5b21b6" /><circle cx="-6" cy="-6" r="7" fill="#fff" /><circle cx="12" cy="-6" r="7" fill="#fff" /><circle cx="-4" cy="-6" r="3" fill={INK} /><circle cx="14" cy="-6" r="3" fill={INK} /><path d="M-7 8H13L8 13L3 8L-2 13Z" fill="#fff" /></>) },
  drum: { name: 'Drum', reach: 25, costumes: 2, draw: (c) => (<><path d="M-23 -12L-14 25H14L23 -12Z" fill="#b45309" /><path d="M-22 -10L-6 24M22 -10L6 24M-8 -8L-15 20M8 -8L15 20" stroke="#fde68a" strokeWidth="2.5" /><ellipse cy="-13" rx="24" ry="8" fill="#fef3c7" stroke="#78350f" strokeWidth="3" /><path d={c % 2 ? 'M10 -34L2 -16' : 'M22 -38L14 -26'} stroke="#78350f" strokeWidth="4" strokeLinecap="round" /></>) },
  cloud: { name: 'Cloud', reach: 28, costumes: 1, draw: () => <path d="M-26 14C-40 14 -38 -6 -24 -6C-22 -24 4 -26 9 -11C20 -18 34 -8 30 2C42 6 36 16 28 14Z" fill="#fff" stroke="#94a3b8" strokeWidth="2.5" /> },
};
export const isPicture = (look: string) => /^\/api\/lab\/pictures\/[\w-]+\.webp$/.test(look);
export const reachOf = (look: string) => LOOKS[look]?.reach ?? (isPicture(look) ? 30 : 26);

/** One character as it stands now. */
export function Character({ look, costume = 1 }: { look: string; costume?: number }) {
  if (isPicture(look)) return <image href={look} x="-40" y="-40" width="80" height="80" preserveAspectRatio="xMidYMid meet" />;
  const found = LOOKS[look] ?? LOOKS.robot;
  return <>{found.draw(((costume - 1) % found.costumes) + 1)}</>;
}
export const LookPicture = ({ look, className }: { look: string; className?: string }) => <svg viewBox="-52 -46 104 92" aria-hidden className={className}><Character look={look} /></svg>;

const stars = (many: number) => Array.from({ length: many }, (_, i) => <circle key={i} cx={(i * 137) % 480} cy={(i * 89) % 330} r={(i % 3) * 0.7 + 0.8} fill="#fff" />);
const SCENES: Record<string, ReactNode> = {
  Plain: <rect width="480" height="360" fill="#fff" />,
  Grid: <><rect width="480" height="360" fill="#fff" /><path d={[...Array.from({ length: 11 }, (_, i) => `M${40 + i * 40 - 0} 0V360`), ...Array.from({ length: 9 }, (_, i) => `M0 ${20 + i * 40}H480`)].join('')} stroke="#e2e8f0" /><path d="M240 0V360M0 180H480" stroke="#94a3b8" strokeWidth="2" />{[-200, -100, 100, 200].map((x) => <text key={x} x={240 + x} y="194" fontSize="11" textAnchor="middle" fill="#64748b">{x}</text>)}{[-100, 100].map((y) => <text key={y} x="246" y={184 - y} fontSize="11" fill="#64748b">{y}</text>)}</>,
  Sky: <><rect width="480" height="360" fill="#7dd3fc" /><circle cx="410" cy="60" r="34" fill="#fde047" /><g fill="#fff" opacity=".9"><path d="M60 90c-22 0-20-28 0-26 4-24 40-24 44 0 24-4 26 26 4 26zM250 140c-18 0-16-22 0-21 4-19 32-19 35 0 20-3 21 21 3 21z" /></g></>,
  Grass: <><rect width="480" height="260" fill="#bae6fd" /><circle cx="70" cy="60" r="28" fill="#fde047" /><path d="M0 230Q120 190 240 226T480 216V360H0Z" fill="#4ade80" /><path d="M0 290Q160 260 480 286V360H0Z" fill="#22c55e" /><path d="M400 222v-50" stroke="#78350f" strokeWidth="12" /><circle cx="400" cy="150" r="42" fill="#15803d" /></>,
  Beach: <><rect width="480" height="190" fill="#7dd3fc" /><circle cx="90" cy="60" r="30" fill="#fde047" /><rect y="170" width="480" height="70" fill="#0ea5e9" /><path d="M0 232Q60 220 120 232T240 232T360 232T480 232V360H0Z" fill="#fde68a" /><path d="M392 300C400 250 396 210 410 170" stroke="#92400e" strokeWidth="11" fill="none" /><g fill="#16a34a"><path d="M410 170C370 140 340 160 332 184C362 172 386 170 410 170ZM410 170C450 140 476 160 480 184C456 172 432 170 410 170ZM410 170C390 130 410 112 430 110C430 132 424 150 410 170Z" /></g></>,
  City: <><rect width="480" height="360" fill="#bfdbfe" />{[[10, 120], [80, 70], [150, 150], [215, 95], [290, 130], [355, 60], [425, 140]].map(([x, y], i) => <g key={x}><rect x={x} y={y} width="58" height={300 - y} fill={['#94a3b8', '#64748b', '#a8a29e'][i % 3]} /><path d={`M${x + 12} ${y + 14}V290M${x + 29} ${y + 14}V290M${x + 46} ${y + 14}V290`} stroke="#fef9c3" strokeWidth="8" strokeDasharray="10 12" /></g>)}<rect y="296" width="480" height="64" fill="#475569" /><path d="M0 328H480" stroke="#fef9c3" strokeWidth="4" strokeDasharray="26 18" /></>,
  Night: <><rect width="480" height="360" fill="#1e1b4b" />{stars(50)}<circle cx="396" cy="66" r="32" fill="#fef9c3" /><circle cx="382" cy="58" r="28" fill="#1e1b4b" /><path d="M0 300Q120 262 250 296T480 286V360H0Z" fill="#0f172a" /></>,
  Space: <><rect width="480" height="360" fill="#0b1026" />{stars(90)}<circle cx="96" cy="270" r="54" fill="#c2410c" /><circle cx="80" cy="256" r="10" fill="#9a3412" /><circle cx="116" cy="286" r="14" fill="#9a3412" /><circle cx="392" cy="76" r="26" fill="#a5b4fc" /><ellipse cx="392" cy="76" rx="46" ry="9" fill="none" stroke="#e0e7ff" strokeWidth="5" transform="rotate(-18 392 76)" /></>,
  'Under water': <><rect width="480" height="360" fill="#0e7490" /><path d="M0 0H480V60Q360 90 240 60T0 60Z" fill="#22d3ee" opacity=".5" /><path d="M0 320Q120 296 240 318T480 312V360H0Z" fill="#fcd34d" /><g stroke="#15803d" strokeWidth="9" fill="none" strokeLinecap="round"><path d="M60 326C44 290 78 270 58 226" /><path d="M86 326C98 296 72 280 90 250" /><path d="M420 322C404 280 440 260 420 210" /></g><g fill="#fff" opacity=".5"><circle cx="180" cy="120" r="6" /><circle cx="196" cy="90" r="9" /><circle cx="330" cy="170" r="7" /></g></>,
  Classroom: <><rect width="480" height="270" fill="#fef3c7" /><rect y="270" width="480" height="90" fill="#d6a46a" /><rect x="110" y="40" width="260" height="140" rx="6" fill="#166534" stroke="#92400e" strokeWidth="9" /><path d="M136 84h90M136 112h150M136 140h110" stroke="#dcfce7" strokeWidth="5" strokeLinecap="round" /><rect x="24" y="70" width="56" height="76" fill="#bae6fd" stroke="#92400e" strokeWidth="6" /><path d="M52 70v76M24 108h56" stroke="#92400e" strokeWidth="4" /></>,
};
export const Backdrop = ({ name }: { name: string }) => <>{SCENES[name] ?? SCENES.Plain}</>;
