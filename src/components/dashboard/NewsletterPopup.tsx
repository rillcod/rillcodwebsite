'use client';

import { useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { NewsletterBody } from '@/components/newsletters/NewsletterBody';
import { NewsletterPrintSheet } from '@/components/newsletters/NewsletterPrintSheet';
import { NewsletterSheet } from '@/components/newsletters/NewsletterSheet';
import { PLAIN, PRIMARY, showDate } from '@/components/newsletters/types';
import { createClient } from '@/lib/supabase/client';

type Item = { id: string; title: string; content: string; status: string | null; published_at: string | null };
const COLUMNS = 'id, title, content, status, published_at';

/** Shows a newsletter the person has not read yet, once, when they open the portal. */
export default function NewsletterPopup({ userId }: { userId: string }) {
  const wanted = useSearchParams().get('newsletterId');
  const router = useRouter();
  const [item, setItem] = useState<Item | null>(null);
  const [printing, setPrinting] = useState(false);

  useEffect(() => {
    if (!userId) return;
    let current = true;
    void (async () => {
      const db = createClient();
      if (wanted) {
        const { data } = await db.from('newsletters').select(COLUMNS).eq('id', wanted).maybeSingle();
        if (current && data) setItem(data);
        return;
      }
      // Inner join on the status: one taken back to a draft must not hide the next one.
      const { data } = await db.from('newsletter_delivery').select(`id, newsletters!inner(${COLUMNS})`)
        .eq('user_id', userId).eq('is_viewed', false).eq('newsletters.status', 'published')
        .order('delivered_at', { ascending: false }).limit(1).maybeSingle();
      const found = data?.newsletters as unknown as Item | Item[] | undefined;
      const next = Array.isArray(found) ? found[0] : found;
      if (current && next) setItem(next);
    })();
    return () => { current = false; };
  }, [userId, wanted]);

  if (!item) return null;

  const close = () => {
    void fetch(`/api/newsletters/${item.id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'viewed' }), keepalive: true,
    }).catch(() => undefined);
    if (wanted) {
      const params = new URLSearchParams(window.location.search);
      params.delete('newsletterId');
      router.replace(`${window.location.pathname}${params.size ? `?${params}` : ''}`, { scroll: false });
    }
    setItem(null);
  };

  if (printing) {
    return <NewsletterPrintSheet page={{ title: item.title, content: item.content, date: item.published_at }} onClose={() => setPrinting(false)} />;
  }
  return (
    <NewsletterSheet wide title="School news" onClose={close} footer={(
      <div className="flex gap-2 sm:justify-end">
        <button type="button" onClick={() => setPrinting(true)} className={`${PLAIN} flex-1 sm:flex-none`}>Print or share</button>
        <button type="button" onClick={close} className={`${PRIMARY} flex-1 sm:flex-none`}>I have read it</button>
      </div>
    )}>
      <p className="text-sm text-muted-foreground">{showDate(item.published_at)}</p>
      <h1 className="mb-4 mt-1 break-words text-2xl font-bold leading-tight">{item.title}</h1>
      <NewsletterBody content={item.content} />
    </NewsletterSheet>
  );
}
