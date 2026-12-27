'use client';

import { useMemo, useState } from 'react';
import { MAIN_BUTTON, PLAIN_BUTTON } from '@/components/people/PeopleList';
import type { InboxChat } from '@/lib/inbox/types';
import { Face, FIELD, listTime, plainWords } from './parts';

type Show = 'all' | 'new' | 'nobody';

export function ChatList({ chats, openId, staff, loading, error, onOpen, onNew, onRetry }: {
  chats: InboxChat[]; openId?: string; staff: boolean; loading: boolean; error: string;
  onOpen: (chat: InboxChat) => void; onNew: () => void; onRetry: () => void;
}) {
  const [search, setSearch] = useState('');
  const [show, setShow] = useState<Show>('all');
  const nobody = (chat: InboxChat) => chat.kind === 'office' && !chat.watching && !chat.answered_by && chat.unread > 0;
  const tests: Record<Show, (chat: InboxChat) => boolean> = { all: () => true, new: (chat) => chat.unread > 0, nobody };
  const shown = useMemo(() => {
    const asked = search.toLowerCase().split(/\s+/).filter(Boolean);
    return chats.filter((chat) => tests[show](chat) && asked.every((word) => `${chat.name} ${chat.about} ${chat.last_words} ${chat.phone ?? ''}`.toLowerCase().includes(word)));
  }, [chats, search, show]); // eslint-disable-line react-hooks/exhaustive-deps
  const choices: Array<[Show, string]> = [['all', 'All'], ['new', 'New'], ...(staff ? [['nobody', 'Nobody answering'] as [Show, string]] : [])];

  return (
    <>
      <div className="shrink-0 space-y-3 border-b border-border p-3">
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-xl font-bold text-foreground">Inbox</h1>
          <button type="button" onClick={onNew} className={MAIN_BUTTON}>New message</button>
        </div>
        {chats.length > 5 && <input type="search" aria-label="Search chats" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search by name or words" className={FIELD} />}
        {chats.length > 1 && (
          <div className="flex flex-wrap gap-2" role="group" aria-label="Which chats to show">
            {choices.map(([key, label]) => {
              const count = chats.filter(tests[key]).length;
              return (
                <button key={key} type="button" aria-pressed={show === key} onClick={() => setShow(key)}
                  className={`min-h-11 rounded-xl border px-3 text-sm font-semibold ${show === key ? 'border-primary bg-primary/10 text-primary' : 'border-border bg-background text-foreground hover:bg-muted'}`}>
                  {label}{key !== 'all' && count > 0 ? ` (${count})` : ''}
                </button>
              );
            })}
          </div>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {loading ? <p className="p-6 text-sm text-muted-foreground">Loading your chats…</p>
          : error ? <div className="space-y-3 p-6 text-sm"><p>{error}</p><button type="button" onClick={onRetry} className={PLAIN_BUTTON}>Try again</button></div>
            : shown.length === 0 ? <p className="p-6 text-sm text-muted-foreground">{chats.length === 0 ? 'No chats yet. Tap New message to write to someone.' : show === 'new' && !search ? 'Nothing new. You have read everything.' : 'No chat matches.'}</p>
              : (
                <ul>
                  {shown.map((chat) => (
                    <li key={chat.id} className="border-b border-border last:border-0">
                      <button type="button" onClick={() => onOpen(chat)} aria-current={openId === chat.id || undefined}
                        className={`flex w-full items-center gap-3 px-3 py-3 text-left ${openId === chat.id ? 'bg-primary/10' : 'hover:bg-muted'}`}>
                        <Face name={chat.name} />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-baseline justify-between gap-2">
                            <span className={`truncate text-[15px] text-foreground ${chat.unread ? 'font-bold' : 'font-semibold'}`}>{chat.name}</span>
                            <span className="shrink-0 text-xs text-muted-foreground">{listTime(chat.last_at)}</span>
                          </span>
                          <span className="block truncate text-xs text-muted-foreground">{chat.about}{chat.answered_by_name ? ` · ${chat.answered_by_name} answers` : ''}</span>
                          <span className="mt-0.5 flex items-center justify-between gap-2">
                            <span className={`truncate text-sm ${chat.unread ? 'font-semibold text-foreground' : 'text-muted-foreground'}`}>{plainWords(chat.last_words) || 'No messages yet'}</span>
                            {chat.unread > 0 && <span className="flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full bg-primary px-1.5 text-xs font-bold text-primary-foreground"><span className="sr-only">New messages: </span>{chat.unread > 99 ? '99+' : chat.unread}</span>}
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
      </div>
    </>
  );
}
