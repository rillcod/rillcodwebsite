import type { ReactNode } from 'react';
import Link from 'next/link';

/** The parts of a lesson, a project and home practice. They look and read the same wherever they appear. */
const CARD = 'rounded-2xl border border-border bg-card p-4 sm:p-6';
export const PART = 'text-base font-bold text-foreground';

export function Part({ title, children, tone = '' }: { title?: ReactNode; children: ReactNode; tone?: string }) {
  return <section className={`${CARD} ${tone}`}>{title && <h3 className={`mb-3 ${PART}`}>{title}</h3>}{children}</section>;
}

export function NewWords({ title, terms, words }: { title?: string; terms: Array<Record<string, any>>; words: (text: string) => ReactNode }) {
  return (
    <Part title={title || 'New words'}>
      <dl className="divide-y divide-border">
        {terms.map((item, at) => (
          <div key={at} className="grid gap-x-6 gap-y-1 py-3 first:pt-0 last:pb-0 sm:grid-cols-[minmax(8rem,14rem)_1fr]">
            <dt className="break-words text-[15px] font-semibold text-foreground">{item.term || item.label || item.word}</dt>
            <dd className="min-w-0 break-words">{words(String(item.definition || item.value || item.meaning || ''))}</dd>
          </div>
        ))}
      </dl>
    </Part>
  );
}

export function Steps({ title, steps, words }: { title?: string; steps: any[]; words: (text: string) => ReactNode }) {
  return (
    <Part title={title}>
      <ol className="space-y-3">
        {steps.map((step, at) => (
          <li key={at} className="flex gap-3">
            <span aria-hidden className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-primary/15 text-sm font-bold text-primary">{at + 1}</span>
            <div className="min-w-0 flex-1 break-words pt-0.5">{words(typeof step === 'string' ? step : step?.text || step?.content || step?.label || '')}</div>
          </li>
        ))}
      </ol>
    </Part>
  );
}

const KINDS = {
  warning: ['Watch out', '!border-amber-600/40 !bg-amber-500/10'], challenge: ['Too easy? Try this', '!border-violet-600/40 !bg-violet-500/10'],
  now: ['Happening now', '!border-sky-600/40 !bg-sky-500/10'], info: ['Remember', '!border-primary/30 !bg-primary/5'],
} as const;
/** The usual mistake, a challenge for those who found it easy, what is happening now, or something to remember. */
export function Remember({ kind, children }: { kind?: string; children: ReactNode }) {
  const [title, tone] = KINDS[kind as keyof typeof KINDS] ?? KINDS.info;
  return <Part title={title} tone={tone}>{children}</Part>;
}

/** What to do after the lesson, with a link when the class has it as marked work. */
export function HomePractice({ title, children, handIn, href, project }: { title?: string; children: ReactNode; handIn: string[]; href?: string; project?: boolean }) {
  return (
    <Part title={title || 'Home practice'} tone="!border-emerald-600/30 !bg-emerald-500/5">
      <div className="space-y-4">
        {children}
        {handIn.length > 0 && (
          <div>
            <p className="mb-1.5 text-sm font-semibold text-foreground">What to hand in</p>
            <ul className="list-disc space-y-1 pl-5 text-[15px] leading-relaxed text-foreground">{handIn.map((item, at) => <li key={at} className="break-words">{item}</li>)}</ul>
          </div>
        )}
        {href && <Link href={href} className="inline-flex min-h-11 items-center rounded-lg bg-emerald-700 px-5 text-sm font-semibold text-white hover:bg-emerald-800">{project ? 'Open the project' : 'Open and hand in'}</Link>}
      </div>
    </Part>
  );
}
