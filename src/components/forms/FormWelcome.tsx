import type { ComponentType, ReactNode } from 'react';
import { brandAssets, brandContact } from '@/config/brand';

export type WelcomePoint = { icon: ComponentType<{ className?: string }>; title: string; say: string };

/** Learners join under the blue of the brand, schools under the green of the partnership pages. */
const TONES = {
  learner: 'bg-[linear-gradient(150deg,#07143d_0%,#0b2f86_55%,#5b1440_88%,#a3121b_115%)]',
  school: 'bg-[linear-gradient(150deg,#022c22_0%,#065f46_60%,#0f766e_110%)]',
} as const;

/** Beside a registration form: who we are, what you get, what happens next. On a phone only the top shows, so the form comes first. */
export function FormWelcome({ tone, title, say, points, steps, heading: Heading = 'h1' }: {
  tone: keyof typeof TONES;
  title: string;
  say: ReactNode;
  points: readonly WelcomePoint[];
  steps: readonly string[];
  /** h2 when the page around it already has its own title. */
  heading?: 'h1' | 'h2';
}) {
  return (
    <aside className={`relative overflow-hidden rounded-3xl border border-white/15 p-5 text-white shadow-xl sm:p-7 lg:sticky lg:top-6 lg:p-8 ${TONES[tone]}`}>
      <div className="flex items-center gap-3">
        <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-white"><img src={brandAssets.logo} alt="" className="h-9 w-auto" /></span>
        <p className="font-bold leading-tight">{brandContact.displayName}</p>
      </div>
      <Heading className="mt-5 text-3xl font-bold leading-tight tracking-tight sm:text-4xl">{title}</Heading>
      <p className="mt-2 text-base leading-relaxed text-white/90">{say}</p>
      <div className="hidden lg:block">
        <ul className="mt-7 space-y-5">
          {points.map(({ icon: Icon, title: name, say: what }) => (
            <li key={name} className="flex gap-3.5">
              <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-xl bg-white/15"><Icon className="size-5" /></span>
              <span><strong className="block text-[15px]">{name}</strong><span className="text-sm leading-relaxed text-white/85">{what}</span></span>
            </li>
          ))}
        </ul>
        <div className="mt-7 rounded-2xl bg-white/10 p-4">
          <p className="text-[15px] font-bold">What happens next</p>
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-white/90">{steps.map((one) => <li key={one}>{one}</li>)}</ol>
        </div>
      </div>
    </aside>
  );
}
