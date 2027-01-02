'use client';

import type { SpecialProgramPage } from '@/lib/special-programs/types';
import { manualWhatsAppUrl } from '@/lib/whatsapp/approval';

/** Who asked to be told, first come first. Writing to a family is always done by a person. */
export function WaitingList({ waiting, what, link }: { waiting: NonNullable<SpecialProgramPage['waiting']>; what: 'place' | 'lesson time'; link: string }) {
  if (!waiting.length) return null;
  return (
    <details className="text-sm">
      <summary className="flex min-h-11 cursor-pointer items-center font-semibold text-primary">{waiting.length} waiting for a {what}</summary>
      <ol className="divide-y divide-border">
        {waiting.map((w) => (
          <li key={w.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2">
            <span className="min-w-0">
              <strong className="text-foreground">{w.child}</strong> <span className="text-muted-foreground">{w.parent}, since {new Date(w.since).toLocaleDateString('en-GB', { timeZone: 'Africa/Lagos', day: 'numeric', month: 'short' })}</span>
              {w.wants && <span className="block text-muted-foreground">Would like: {w.wants}</span>}
            </span>
            <span className="flex gap-4">
              <a target="_blank" rel="noopener noreferrer" className="flex min-h-11 items-center font-semibold text-primary"
                href={manualWhatsAppUrl(w.phone, `Hello ${w.parent}. A ${what} is now open for ${w.child}. Please take it here before it goes: ${link}#register`)}>Tell them it is open</a>
              <a href={`tel:${w.phone}`} className="flex min-h-11 items-center font-semibold text-primary">{w.phone}</a>
            </span>
          </li>
        ))}
      </ol>
    </details>
  );
}
