import type { ReactNode } from 'react';

export const day = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

/** One part of a person's page. */
export function Block({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-3 rounded-2xl border border-border bg-card p-4 sm:p-5">
      <div className="flex min-h-11 flex-wrap items-center justify-between gap-2"><h3 className="text-lg font-bold">{title}</h3>{action}</div>
      {children}
    </section>
  );
}
