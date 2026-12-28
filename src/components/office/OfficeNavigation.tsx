'use client';

import { useOffice } from './OfficeContext';
import { INBOX_SECTIONS, OFFICE_WORKSPACES, SETTINGS_SECTIONS, type OfficeWorkspace } from './types';

/** The office menu on a computer. A phone shows the same names in one row at the top. */
export function OfficeNavigation() {
  const { workspace, section, summary, setWorkspace } = useOffice();
  const badge = (key: OfficeWorkspace) => (key === 'cases' ? summary?.unassigned || summary?.needsAttention : key === 'settings' ? summary?.failedMessages : 0) || 0;
  const inside = { inbox: INBOX_SECTIONS, settings: SETTINGS_SECTIONS } as Partial<Record<OfficeWorkspace, typeof INBOX_SECTIONS | typeof SETTINGS_SECTIONS>>;

  return (
    <nav aria-label="Office Center" className="sticky top-4 rounded-2xl border border-border bg-card p-2">
      <ul className="space-y-1">
        {OFFICE_WORKSPACES.map(({ key, label }) => {
          const active = workspace === key;
          return (
            <li key={key}>
              <button type="button" aria-current={active ? 'page' : undefined} onClick={() => setWorkspace(key, null)}
                className={`flex min-h-11 w-full items-center justify-between gap-2 rounded-xl px-3 text-left text-sm font-semibold ${active ? 'bg-primary text-primary-foreground' : 'text-foreground hover:bg-muted'}`}>
                {label}
                {badge(key) > 0 && <span className={`rounded-full px-2 text-xs font-bold tabular-nums ${active ? 'bg-white/20' : 'bg-amber-500/20 text-amber-900 dark:text-amber-200'}`}>{badge(key)}</span>}
              </button>
              {active && inside[key] && (
                <ul className="ml-3 mt-1 border-l border-border pl-2">
                  {inside[key]!.map((item) => (
                    <li key={item.key}>
                      <button type="button" aria-current={section === item.key ? 'true' : undefined} onClick={() => setWorkspace(key, item.key)}
                        className={`min-h-11 w-full rounded-lg px-2 text-left text-sm ${section === item.key ? 'bg-muted font-semibold text-foreground' : 'text-muted-foreground hover:text-foreground'}`}>{item.label}</button>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
