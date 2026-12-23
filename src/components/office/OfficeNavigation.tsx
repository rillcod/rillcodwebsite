'use client';

import { useOffice } from './OfficeContext';
import {
  INBOX_SECTIONS,
  OFFICE_ZONES,
  SETTINGS_SECTIONS,
  defaultWorkspaceForZone,
  officeZoneForWorkspace,
  type InboxSection,
  type OfficeWorkspace,
  type SettingsSection,
} from './types';

const WORKSPACE_SHORTCUTS: Record<OfficeWorkspace, string> = {
  desk: '1',
  cases: '2',
  inbox: '3',
  duty: '4',
  feedback: '5',
  crm: '6',
  newsletters: '7',
  settings: '8',
};

const WORKSPACE_LABELS: Record<OfficeWorkspace, string> = {
  desk: 'Desk',
  cases: 'Help requests',
  duty: 'Duty roster',
  inbox: 'WhatsApp inbox',
  feedback: 'Feedback',
  crm: 'Retention',
  newsletters: 'Newsletters',
  settings: 'Settings',
};

type Props = {
  mobileOpen?: boolean;
  onNavigate?: () => void;
};

export function OfficeNavigation({ mobileOpen = true, onNavigate }: Props) {
  const { workspace, section, summary, setWorkspace, snapshotMeta } = useOffice();
  const activeZone = officeZoneForWorkspace(workspace);

  const workspaceBadge = (key: OfficeWorkspace) => {
    if (key === 'cases' && summary) {
      if (summary.unassigned > 0) return summary.unassigned;
      if (summary.needsAttention > 0) return summary.needsAttention;
    }
    if (key === 'settings' && summary && summary.failedMessages > 0) return summary.failedMessages;
    return null;
  };

  const chooseWorkspace = (next: OfficeWorkspace, nextSection?: InboxSection | SettingsSection | null) => {
    setWorkspace(next, nextSection ?? null);
    onNavigate?.();
  };

  if (!mobileOpen) return null;

  return (
    <nav aria-label="Office Center" className="flex h-full min-h-0 flex-col gap-4">
      <div className="rounded-2xl border border-border bg-card p-3">
        <p className="text-[11px] font-black uppercase tracking-widest text-muted-foreground">Office status</p>
        <p className="mt-2 text-xs text-muted-foreground">
          {snapshotMeta?.stale ? (
            <span className="font-bold text-amber-700 dark:text-amber-400">Counts may be stale</span>
          ) : snapshotMeta?.lastUpdatedAt ? (
            <>Updated {new Date(snapshotMeta.lastUpdatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</>
          ) : snapshotMeta?.loading ? (
            'Loading summary…'
          ) : (
            'Summary not loaded'
          )}
        </p>
        {summary ? (
          <p className="mt-1 text-xs text-muted-foreground">
            Attention {summary.needsAttention} · Unassigned {summary.unassigned}
          </p>
        ) : null}
      </div>

      {OFFICE_ZONES.map((group) => (
        <section key={group.key} aria-labelledby={`office-nav-${group.key}`}>
          <h2
            id={`office-nav-${group.key}`}
            className="px-2 text-[11px] font-black uppercase tracking-widest text-muted-foreground"
          >
            {group.label}
          </h2>
          <ul className="mt-2 space-y-1">
            {group.workspaces.map((key) => {
              const active = workspace === key && activeZone === group.key;
              const badge = workspaceBadge(key);
              return (
                <li key={key}>
                  <button
                    type="button"
                    aria-current={active ? 'page' : undefined}
                    onClick={() => chooseWorkspace(key)}
                    className={`flex min-h-10 w-full touch-manipulation items-center justify-between rounded-xl px-3 py-2 text-left text-sm font-bold transition-colors ${
                      active ? 'bg-primary text-primary-foreground shadow-sm' : 'text-foreground hover:bg-muted'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <span>{WORKSPACE_LABELS[key]}</span>
                    </span>
                    <span className="flex items-center gap-1.5">
                      {badge ? (
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-black ${
                            active ? 'bg-white/20 text-primary-foreground' : 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                          }`}
                        >
                          {badge}
                        </span>
                      ) : null}
                      <kbd className={`hidden lg:inline rounded px-1.5 py-0.5 text-[11px] font-bold ${
                        active ? 'bg-white/15 text-primary-foreground' : 'bg-muted text-muted-foreground'
                      }`}>
                        {WORKSPACE_SHORTCUTS[key]}
                      </kbd>
                    </span>
                  </button>
                  {key === 'inbox' && workspace === 'inbox' ? (
                    <ul className="ml-3 mt-1 space-y-1 border-l border-border pl-3">
                      {INBOX_SECTIONS.map((item) => (
                        <li key={item.key}>
                          <button
                            type="button"
                            aria-current={section === item.key ? 'true' : undefined}
                            onClick={() => chooseWorkspace('inbox', item.key)}
                            className={`block w-full rounded-lg px-2 py-1.5 text-left text-xs font-bold ${
                              section === item.key ? 'bg-muted text-foreground' : 'text-muted-foreground'
                            }`}
                          >
                            {item.label}
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {key === 'settings' && workspace === 'settings' ? (
                    <ul className="ml-3 mt-1 space-y-1 border-l border-border pl-3">
                      {SETTINGS_SECTIONS.map((item) => (
                        <li key={item.key}>
                          <button
                            type="button"
                            aria-current={section === item.key ? 'true' : undefined}
                            onClick={() => chooseWorkspace('settings', item.key)}
                            className={`block w-full rounded-lg px-2 py-1.5 text-left text-xs font-bold ${
                              section === item.key ? 'bg-muted text-foreground' : 'text-muted-foreground'
                            }`}
                          >
                            {item.label}
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ))}

      <button
        type="button"
        onClick={() => chooseWorkspace(defaultWorkspaceForZone('today'))}
        className="mt-auto rounded-xl border border-border px-3 py-2 text-xs font-black text-primary"
      >
        Back to Today
      </button>
    </nav>
  );
}
