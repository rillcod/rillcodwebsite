'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { MONITORING_SYSTEM } from './types';
import { useOffice } from './OfficeContext';

type CommandItem = {
  id: string;
  label: string;
  hint?: string;
  run: () => void;
};

export function OfficeCommandBar() {
  const office = useOffice();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const baseCommands = useMemo<CommandItem[]>(
    () => [
      { id: 'desk', label: 'Desk', run: () => office.setWorkspace('desk') },
      { id: 'cases', label: 'Help requests', run: () => office.setWorkspace('cases') },
      { id: 'inbox', label: 'WhatsApp chats', run: () => office.setWorkspace('inbox', 'chats') },
      { id: 'groups', label: 'WhatsApp groups', run: () => office.setWorkspace('inbox', 'groups') },
      { id: 'feedback', label: 'Feedback and questions', run: () => office.setWorkspace('feedback') },
      { id: 'duty', label: 'Who is on duty', run: () => office.setWorkspace('duty') },
      { id: 'crm', label: 'Contacts', hint: 'Families, schools and enquiries', run: () => office.setWorkspace('crm') },
      { id: 'newsletters', label: 'Newsletters', run: () => office.setWorkspace('newsletters') },
      { id: 'automation', label: 'Automatic messages', run: () => office.setWorkspace('settings', 'automation') },
      { id: 'templates', label: 'Wording of messages', run: () => office.setWorkspace('settings', 'templates') },
      { id: 'health', label: 'System check', run: () => { window.location.assign(MONITORING_SYSTEM); } },
      { id: 'results', label: 'Help requests and ratings', run: () => { window.location.assign(MONITORING_SYSTEM); } },
      {
        id: 'partnerships',
        label: 'Partnerships',
        run: () => { window.location.assign('/dashboard/partnerships'); },
      },
      {
        id: 'classes',
        label: 'Classes',
        run: () => { window.location.assign('/dashboard/classes'); },
      },
      {
        id: 'finance',
        label: 'Finance',
        run: () => { window.location.assign('/dashboard/finance'); },
      },
      {
        id: 'academic-exceptions',
        label: 'Classes that need putting right',
        run: () => { window.location.assign('/dashboard/academic#academic-exceptions'); },
      },
      {
        id: 'accountability',
        label: 'Monitoring',
        run: () => { window.location.assign('/dashboard/accountability'); },
      },
    ],
    [office],
  );

  const attentionCommands = useMemo<CommandItem[]>(() => {
    const rows = office.deskPayload?.attention ?? [];
    return rows
      .filter((row) => {
        const q = query.trim().toLowerCase();
        if (!q) return true;
        return `${row.person} ${row.item} ${row.owner} ${row.reason}`.toLowerCase().includes(q);
      })
      .slice(0, 8)
      .map((row) => ({
        id: row.id,
        label: `${row.person}: ${row.item}`,
        hint: row.caseId ? row.reason : row.reason,
        run: () => {
          if (row.openTarget === 'families') window.location.assign('/dashboard/parents');
          else if (row.caseId) office.openCase(row.caseId);
          else window.location.assign(MONITORING_SYSTEM);
        },
      }));
  }, [office, query]);

  const filteredBase = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return baseCommands;
    return baseCommands.filter((command) =>
      `${command.label} ${command.hint || ''}`.toLowerCase().includes(q),
    );
  }, [baseCommands, query]);

  const commands = query.trim()
    ? [...filteredBase, ...attentionCommands]
    : baseCommands;

  const onKeyDown = useCallback(
    (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setOpen((value) => !value);
      }
      if (event.key === 'Escape') setOpen(false);
    },
    [],
  );

  useEffect(() => {
    const onOpenCommand = () => setOpen(true);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('rillcod:office-command-open', onOpenCommand);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('rillcod:office-command-open', onOpenCommand);
    };
  }, [onKeyDown]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-4 pt-[12vh]">
      <button type="button" className="absolute inset-0" aria-label="Close" onClick={() => setOpen(false)} />
      <div className="relative w-full max-w-xl overflow-hidden rounded-2xl border border-border bg-card shadow-2xl">
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Where do you want to go?"
          className="w-full border-b border-border bg-background px-4 py-3 text-base outline-none"
        />
        <ul className="max-h-[50dvh] overflow-y-auto p-2">
          {commands.map((command) => (
            <li key={command.id}>
              <button
                type="button"
                onClick={() => {
                  command.run();
                  setOpen(false);
                  setQuery('');
                }}
                className="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left hover:bg-muted"
              >
                <span className="min-w-0 break-words text-sm font-semibold">{command.label}</span>
                {command.hint ? <span className="shrink-0 text-xs text-muted-foreground">{command.hint}</span> : null}
              </button>
            </li>
          ))}
          {!commands.length ? (
            <li className="px-3 py-6 text-center text-sm text-muted-foreground">No matches.</li>
          ) : null}
        </ul>
      </div>
    </div>
  );
}
