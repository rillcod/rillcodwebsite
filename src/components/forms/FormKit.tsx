'use client';

import { Children, cloneElement, isValidElement, useId, type ReactElement, type ReactNode } from 'react';

/** Big enough to tap, and 16px on a phone so the screen does not jump when a box is tapped. */
export const boxLook = (bad?: boolean) =>
  `w-full min-h-12 rounded-xl border bg-background px-4 py-3 text-base font-medium text-foreground placeholder:text-muted-foreground/60 transition-colors focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 sm:text-sm ${bad ? 'border-rose-500 ring-1 ring-rose-500/30' : 'border-border'}`;

export const labelLook = (bad?: boolean) =>
  `block text-sm font-semibold ${bad ? 'text-rose-600 dark:text-rose-400' : 'text-foreground'}`;

const problemLook = 'text-sm font-medium text-rose-600 dark:text-rose-400';

/** One question: its label, its box, and what is wrong with the answer right under it. */
export function Field({ label, optional, hint, problem, children }: {
  label: string;
  optional?: boolean;
  hint?: ReactNode;
  problem?: string;
  children: ReactNode;
}) {
  const made = useId();
  const [first, ...rest] = Children.toArray(children);
  const box = isValidElement(first) ? (first as ReactElement<Record<string, unknown>>) : null;
  const id = (box?.props.id as string | undefined) ?? made;
  const noteId = `${id}-note`;
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className={labelLook(Boolean(problem))}>
        {label}{optional && <span className="font-normal text-muted-foreground"> (you can skip this)</span>}
      </label>
      {box ? cloneElement(box, { id, 'aria-invalid': problem ? true : undefined, 'aria-describedby': problem || hint ? noteId : undefined }) : first}
      {rest}
      {(problem || hint) && <p id={noteId} className={problem ? problemLook : 'text-sm text-muted-foreground'}>{problem || hint}</p>}
    </div>
  );
}

/** `tag` is the one fact to see first, such as the fee. */
export type Choice = { value: string; label: string; note?: ReactNode; tag?: string; icon?: ReactNode };

/** A question answered with one tap. */
export function Choices({ label, name, value, options, onChange, problem, columns = 2, hideLabel }: {
  label: string;
  name: string;
  value: string;
  options: readonly Choice[];
  onChange: (value: string) => void;
  problem?: string;
  columns?: 1 | 2 | 3;
  hideLabel?: boolean;
}) {
  const id = useId();
  const grid = columns === 1 ? 'grid-cols-1' : columns === 3 ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-2';
  return (
    <fieldset className="space-y-1.5">
      <legend className={hideLabel ? 'sr-only' : `${labelLook(Boolean(problem))} mb-1.5`}>{label}</legend>
      <div className={`grid gap-2 ${grid}`}>
        {options.map((o, i) => {
          const on = value === o.value;
          return (
            <label key={o.value} className={`relative flex min-h-12 cursor-pointer flex-col justify-center rounded-xl border px-4 py-2.5 transition-colors focus-within:ring-2 focus-within:ring-primary/40 ${on ? 'border-primary bg-primary/10' : problem ? 'border-rose-500' : 'border-border bg-background hover:border-primary/50'}`}>
              <input type="radio" name={`${name}-${id}`} value={o.value} checked={on} onChange={() => onChange(o.value)}
                aria-invalid={problem && i === 0 ? true : undefined} aria-describedby={problem ? `${id}-note` : undefined}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
              {o.icon ? (
                <span className="flex items-start gap-3 py-1.5 sm:gap-3.5">
                  <span aria-hidden className={`grid size-10 shrink-0 sm:size-12 place-items-center rounded-xl ${on ? 'bg-primary text-primary-foreground' : 'bg-primary/10 text-primary'}`}>{o.icon}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-base font-bold text-foreground">{o.label}</span>
                    {o.note && <span className="block text-sm text-muted-foreground">{o.note}</span>}
                    {o.tag && <span className="mt-2 inline-block rounded-lg bg-emerald-500/15 px-2.5 py-1 text-sm font-bold tabular-nums text-emerald-800 dark:text-emerald-200">{o.tag}</span>}
                  </span>
                  <span aria-hidden className={`mt-1 hidden size-6 shrink-0 place-items-center sm:grid rounded-full border-2 ${on ? 'border-primary' : 'border-muted-foreground/40'}`}>{on && <span className="size-3 rounded-full bg-primary" />}</span>
                </span>
              ) : (
                <>
                  <span className="flex items-center gap-2.5 text-sm font-semibold text-foreground">
                    <span aria-hidden className={`grid h-4 w-4 shrink-0 place-items-center rounded-full border ${on ? 'border-primary' : 'border-muted-foreground/50'}`}>{on && <span className="h-2 w-2 rounded-full bg-primary" />}</span>
                    {o.label}
                  </span>
                  {o.note && <span className="mt-0.5 pl-[1.625rem] text-sm text-muted-foreground">{o.note}</span>}
                </>
              )}
            </label>
          );
        })}
      </div>
      {problem && <p id={`${id}-note`} className={problemLook}>{problem}</p>}
    </fieldset>
  );
}

/** One part of a form. With `step`, its number turns into a tick once everything in it is answered. */
export function FormPart({ title, step, done, children }: { title: string; step?: number; done?: boolean; children: ReactNode }) {
  return (
    <section className="space-y-4 border-t border-border pt-6 first:border-t-0 first:pt-0">
      <h3 className="flex items-center gap-3 text-lg font-bold text-foreground">
        {step && (
          <span className={`grid size-8 shrink-0 place-items-center rounded-full text-sm font-bold transition-colors ${done ? 'bg-emerald-700 text-white' : 'bg-primary text-primary-foreground'}`}>
            {done ? <svg viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" role="img" aria-label="Done"><path d="m4 10.5 4 4 8-9" /></svg> : step}
          </span>
        )}
        {title}
      </h3>
      {children}
    </section>
  );
}

/** Questions that help us but never stop anyone. */
export function MoreQuestions({ children, title = 'A few extra questions (you can skip these)' }: { children: ReactNode; title?: string }) {
  return (
    <details className="rounded-xl border border-border bg-muted/20 px-4">
      <summary className="flex min-h-12 cursor-pointer items-center text-sm font-semibold text-foreground">{title}</summary>
      <div className="space-y-4 pb-4 pt-1">{children}</div>
    </details>
  );
}

export function Agree({ name, checked, onChange, problem, children }: {
  name: string;
  checked: boolean;
  onChange: (on: boolean) => void;
  problem?: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <div className="space-y-1.5">
      <div className="flex items-start gap-3">
        <input id={id} type="checkbox" name={name} checked={checked} onChange={(e) => onChange(e.target.checked)}
          aria-invalid={problem ? true : undefined} aria-describedby={problem ? `${id}-note` : undefined}
          className="mt-0.5 h-6 w-6 shrink-0 cursor-pointer accent-primary" />
        <label htmlFor={id} className="cursor-pointer text-sm leading-relaxed text-foreground">{children}</label>
      </div>
      {problem && <p id={`${id}-note`} className={problemLook}>{problem}</p>}
    </div>
  );
}

export function KeptNote({ onClear }: { onClear: () => void }) {
  return (
    <p className="flex flex-wrap items-center gap-x-3 rounded-xl border border-sky-500/30 bg-sky-500/10 px-4 py-2 text-sm text-foreground">
      We kept what you typed last time.
      <button type="button" onClick={onClear} className="min-h-11 font-semibold text-primary underline underline-offset-2">Clear it and start again</button>
    </p>
  );
}

/** Takes the person to the first answer that needs fixing, instead of a message far from it. */
export function goToFirstProblem(form: HTMLElement | null) {
  window.setTimeout(() => {
    const box = form?.querySelector<HTMLElement>('[aria-invalid="true"]');
    box?.closest('details')?.setAttribute('open', '');
    box?.focus({ preventScroll: true });
    box?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, 30);
}
