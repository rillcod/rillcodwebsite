'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ask, Face, listTime, plainWords } from '@/components/inbox/parts';
import { useAuth } from '@/contexts/auth-context';
import { chatLink } from '@/lib/inbox/tell-reader';
import type { InboxChat } from '@/lib/inbox/types';

/** The newest chats on the home page. The same list as the Inbox, so the two never disagree. */
export default function InboxPreviewWidget() {
  const { profile } = useAuth();
  const [chats, setChats] = useState<InboxChat[] | null>(null);
  const role = profile?.role ?? '';
  const staff = ['admin', 'teacher', 'school'].includes(role);

  const load = useCallback(() => { ask<{ data: InboxChat[] }>('/api/inbox').then((json) => setChats(json.data)).catch(() => setChats((now) => now ?? [])); }, []);
  useEffect(() => {
    if (!profile?.id) return;
    load();
    const back = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, [profile?.id, load]);

  if (!chats) return null;
  const unread = chats.reduce((sum, chat) => sum + chat.unread, 0);
  // Parents and learners see this only when somebody has written to them.
  if (!staff && !unread) return null;
  const shown = (staff ? chats : chats.filter((chat) => chat.unread)).slice(0, 5);
  const inbox = role === 'admin' ? '/dashboard/office?workspace=inbox&section=chats' : '/dashboard/inbox';
  return (
    <section aria-label="Messages" className="overflow-hidden rounded-2xl border border-border bg-card">
      <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
        <h2 className="text-base font-bold text-foreground">{unread ? `${unread} new ${unread === 1 ? 'message' : 'messages'}` : 'Messages'}</h2>
        <Link href={inbox} className="inline-flex min-h-11 items-center text-sm font-semibold text-primary hover:underline">Open inbox</Link>
      </div>
      {shown.length === 0 ? <p className="p-4 text-sm text-muted-foreground">No messages yet.</p> : (
        <ul className="divide-y divide-border">
          {shown.map((chat) => (
            <li key={chat.id}>
              <Link href={chatLink(role, chat.id)} className="flex items-center gap-3 px-4 py-3 hover:bg-muted">
                <Face name={chat.name} small />
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-2"><span className={`truncate text-sm text-foreground ${chat.unread ? 'font-bold' : 'font-semibold'}`}>{chat.name}</span><span className="shrink-0 text-xs text-muted-foreground">{listTime(chat.last_at)}</span></span>
                  <span className={`block truncate text-sm ${chat.unread ? 'font-semibold text-foreground' : 'text-muted-foreground'}`}>{plainWords(chat.last_words) || 'No messages yet'}</span>
                </span>
                {chat.unread > 0 && <span className="flex h-6 min-w-6 items-center justify-center rounded-full bg-primary px-1.5 text-xs font-bold text-primary-foreground">{chat.unread}</span>}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
