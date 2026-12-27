'use client';

import type { InboxChat } from '@/lib/inbox/types';

export const FIELD = 'min-h-11 w-full rounded-xl border border-border bg-background px-3 text-base text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none sm:text-sm';

export function Face({ name, small = false }: { name: string; small?: boolean }) {
  const letters = name.replace(/[^\p{L}\s]/gu, '').split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0].toUpperCase()).join('') || '#';
  return <span aria-hidden="true" className={`flex shrink-0 items-center justify-center rounded-full bg-primary/10 font-bold text-primary ${small ? 'h-10 w-10 text-sm' : 'h-11 w-11 text-sm'}`}>{letters}</span>;
}

const day = (value: Date) => `${value.getFullYear()}-${value.getMonth()}-${value.getDate()}`;
export const sameDay = (a: string, b: string) => day(new Date(a)) === day(new Date(b));
export function dayName(value: string) {
  const date = new Date(value), today = new Date(), before = new Date();
  before.setDate(today.getDate() - 1);
  if (day(date) === day(today)) return 'Today';
  if (day(date) === day(before)) return 'Yesterday';
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(date.getFullYear() !== today.getFullYear() ? { year: 'numeric' } : {}) });
}
export const clock = (value: string) => new Date(value).toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true });
export const listTime = (value?: string) => !value ? '' : sameDay(value, new Date().toISOString()) ? clock(value) : dayName(value);

/** Messages sent by the system were saved in a computer form. Show only their words. */
export const plainWords = (body: string) => body.replace(/^\[Template: [^\]]*\]\s*(?:Variables:\s*)?/i, 'Automatic message: ').trim();

export const whatsAppLink = (phone: string, text = '') => {
  const digits = phone.replace(/\D/g, '');
  const number = /^0\d{10}$/.test(digits) ? `234${digits.slice(1)}` : digits;
  return `https://wa.me/${number}${text.trim() ? `?text=${encodeURIComponent(text.trim())}` : ''}`;
};

export async function ask<T = any>(url: string, method = 'GET', body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, { method, cache: 'no-store', ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) });
  } catch { throw new Error('No internet. Check your connection and try again.'); }
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(json.error || 'Something went wrong. Please try again.'), { wait: json.wait ?? json.cooldown_remaining_seconds ?? 0 });
  return json;
}
export const words = (cause: unknown) => cause instanceof Error ? cause.message : 'Something went wrong. Please try again.';
export const chatUrl = (chat: Pick<InboxChat, 'kind' | 'id'>) => chat.kind === 'office' ? `/api/inbox?conversation_id=${chat.id}` : `/api/inbox/threads/${chat.kind}/${chat.id}`;
