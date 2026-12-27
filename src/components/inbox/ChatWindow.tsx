'use client';

import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { PLAIN_BUTTON } from '@/components/people/PeopleList';
import { ArrowLeftIcon, PaperAirplaneIcon } from '@/lib/icons';
import type { ChatMessage, InboxChat } from '@/lib/inbox/types';
import { ask, chatUrl, clock, dayName, Face, plainWords, sameDay, whatsAppLink, words } from './parts';

const SMILES = ['👍', '🙏', '😊', '👏', '🎉', '✅', '❤️', '💻', '📚', '⭐', '😂', '🤔'];
const STATE: Record<ChatMessage['state'], string> = { sent: 'Sent', seen: 'Read', app: 'In the app', waiting: 'Not sent on WhatsApp' };
const EVERY = 12_000;

function Words({ children }: { children: string }) {
  return <>{children.split(/(https?:\/\/[^\s]+)/g).map((part, index): ReactNode => index % 2 ? <a key={index} href={part} target="_blank" rel="noopener noreferrer" className="break-all underline">{part}</a> : part)}</>;
}

export function ChatWindow({ chat, staff, onBack, onDetails, onChange, above }: {
  chat: InboxChat; staff: boolean; onBack: () => void; onDetails: () => void; onChange: () => void; above?: ReactNode;
}) {
  const [messages, setMessages] = useState<ChatMessage[] | null>(null);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [wait, setWait] = useState(0);
  const [smiles, setSmiles] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const latest = useRef('');

  const load = useCallback(async (first = false) => {
    try {
      const { data } = await ask<{ data: ChatMessage[] }>(chatUrl(chat));
      setMessages(data);
      if (first) onChange();
    } catch (cause) { if (first) { setMessages([]); setError(words(cause)); } }
  }, [chat.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setMessages(null); setError(''); setWait(0); latest.current = '';
    void load(true);
    const timer = setInterval(() => { if (document.visibilityState === 'visible') void load(); }, EVERY);
    return () => clearInterval(timer);
  }, [load]);

  // Move down only when something new arrives, so reading old messages is never interrupted.
  useEffect(() => {
    const last = messages?.at(-1)?.id ?? '';
    if (last && last !== latest.current && list.current) list.current.scrollTop = list.current.scrollHeight;
    latest.current = last;
  }, [messages]);

  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => setWait((left) => left - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  const grow = () => { const field = box.current; if (field) { field.style.height = 'auto'; field.style.height = `${Math.min(field.scrollHeight + 2, 140)}px`; } };
  useEffect(grow, [text]);

  const send = async () => {
    const body = text.trim();
    if (!body || sending || wait > 0) return;
    setSending(true); setError('');
    try {
      const result = chat.kind === 'office'
        ? await ask('/api/inbox/send', 'POST', { conversation_id: chat.id, message: body })
        : await ask(chatUrl(chat), 'POST', { body });
      // The words leave the box only once they are saved.
      setText('');
      if (result.whatsapp_status === 'pending' && !result.in_app) setError(`${result.message} Tap "Open in WhatsApp" to send it from your own phone.`);
      const left = result.left_today ?? result.policy?.remaining_daily;
      if (!staff && typeof left === 'number' && left <= 3) setError(left === 0 ? 'That was your last message for today.' : `You can send ${left} more ${left === 1 ? 'message' : 'messages'} today.`);
      await load();
      onChange();
    } catch (cause) {
      setWait(Number((cause as { wait?: number }).wait) || 0);
      if (!(cause as { wait?: number }).wait) setError(words(cause));
    } finally { setSending(false); box.current?.focus(); }
  };

  const lastMine = [...(messages ?? [])].reverse().find((message) => message.mine);
  const canWrite = !chat.watching && !chat.stopped;
  return (
    <>
      <header className="flex shrink-0 items-center gap-2 border-b border-border bg-card px-2 py-2 sm:px-3">
        <button type="button" onClick={onBack} aria-label="Back to all chats" className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl text-foreground hover:bg-muted md:hidden"><ArrowLeftIcon aria-hidden="true" className="h-5 w-5" /></button>
        <Face name={chat.name} small />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-base font-bold text-foreground">{chat.name}</h2>
          <p className="truncate text-xs text-muted-foreground">{chat.about}</p>
        </div>
        <button type="button" onClick={onDetails} className={PLAIN_BUTTON}>Details</button>
      </header>

      <div ref={list} className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain bg-muted/40 p-3 sm:p-4" aria-live="polite">
        {messages === null ? <p className="py-8 text-center text-sm text-muted-foreground">Loading…</p>
          : messages.length === 0 && !error ? <p className="py-8 text-center text-sm text-muted-foreground">{canWrite ? 'No messages yet. Write the first one below.' : 'No messages yet.'}</p>
            : messages.map((message, index) => (
              <Fragment key={message.id}>
                {(index === 0 || !sameDay(messages[index - 1].at, message.at)) && <p className="py-2 text-center text-xs font-semibold text-muted-foreground">{dayName(message.at)}</p>}
                <div className={`flex ${message.mine ? 'justify-end' : 'justify-start'}`}>
                  <div className={`max-w-[85%] rounded-2xl px-3 py-2 md:max-w-[70%] ${message.mine ? 'rounded-br-md bg-primary text-primary-foreground' : 'rounded-bl-md border border-border bg-card text-foreground'}`}>
                    {message.from && (chat.watching || (staff && chat.kind === 'office' && message.mine)) && <p className="text-xs font-semibold">{message.from}</p>}
                    <p className="whitespace-pre-wrap break-words text-[15px] leading-relaxed"><Words>{plainWords(message.body)}</Words></p>
                    <p className="mt-0.5 text-right text-xs">{clock(message.at)}</p>
                  </div>
                </div>
                {message.mine && (message.id === lastMine?.id || message.state === 'waiting') && !chat.watching && (staff || message.state === 'seen') && (
                  <p className="text-right text-xs text-muted-foreground">{STATE[message.state]}</p>
                )}
              </Fragment>
            ))}
      </div>

      <div className="shrink-0 space-y-2 border-t border-border bg-card p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        {above}
        {error && <p role="status" className="text-sm font-medium text-foreground">{error}</p>}
        {chat.watching ? <p className="text-sm text-muted-foreground">You can read this chat. Only the two people in it can write.</p>
          : chat.stopped ? <p className="text-sm text-muted-foreground">This person asked us to stop WhatsApp messages. They can send START on WhatsApp to begin again. You can still call or email.</p>
            : (
              <>
                {smiles && (
                  <div className="flex flex-wrap gap-1" role="group" aria-label="Add a picture face">
                    {SMILES.map((smile) => <button key={smile} type="button" aria-label={`Add ${smile}`} onClick={() => { setText((now) => now + smile); setSmiles(false); box.current?.focus(); }} className="min-h-11 min-w-11 rounded-xl text-xl hover:bg-muted">{smile}</button>)}
                  </div>
                )}
                <div className="flex items-end gap-2">
                  <button type="button" onClick={() => setSmiles((open) => !open)} aria-expanded={smiles} aria-label="Faces" className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl text-xl hover:bg-muted">😊</button>
                  <textarea ref={box} aria-label="Your message" value={text} rows={1} maxLength={4096} onChange={(event) => setText(event.target.value)}
                    onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey && window.matchMedia('(pointer: fine)').matches) { event.preventDefault(); void send(); } }}
                    placeholder="Write a message" className="min-h-11 min-w-0 flex-1 resize-none rounded-2xl border border-border bg-background px-3 py-2.5 text-base text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none" />
                  <button type="button" onClick={() => void send()} disabled={!text.trim() || sending || wait > 0} aria-label={wait > 0 ? `Wait ${wait} seconds` : 'Send'}
                    className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full bg-primary px-3 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-40">
                    {wait > 0 ? `${wait}s` : sending ? '…' : <PaperAirplaneIcon aria-hidden="true" className="h-5 w-5" />}
                  </button>
                </div>
                {staff && chat.phone && (
                  <a href={whatsAppLink(chat.phone, text || (lastMine?.state === 'waiting' ? lastMine.body : ''))} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center text-sm font-semibold text-primary hover:underline">Open in WhatsApp</a>
                )}
              </>
            )}
      </div>
    </>
  );
}
