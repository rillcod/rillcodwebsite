'use client';

import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/contexts/auth-context';
import MobilePageHero from '@/components/mobile/MobilePageHero';
import { MOBILE_PAGE_BOTTOM } from '@/components/mobile/mobile-styles';
import { NewsletterBody } from '@/components/newsletters/NewsletterBody';
import { NewsletterEditor, type NewsletterDraft } from '@/components/newsletters/NewsletterEditor';
import { NewsletterList } from '@/components/newsletters/NewsletterList';
import { NewsletterPrintSheet } from '@/components/newsletters/NewsletterPrintSheet';
import { NewsletterSendSheet } from '@/components/newsletters/NewsletterSendSheet';
import { newsLink, PLAIN, PRIMARY, showDate, type Newsletter } from '@/components/newsletters/types';
import { useOfficeOptional } from '@/components/office/OfficeContext';
import { useOfficeAdminRedirect } from '@/components/office/useOfficeAdminRedirect';
import { SpeakerWaveIcon } from '@/lib/icons';

type View = { kind: 'list' } | { kind: 'edit'; item: Newsletter | null; key: number; article?: boolean } | { kind: 'read'; item: Newsletter };

export default function NewslettersPage() {
  const { profile } = useAuth();
  const office = useOfficeOptional();
  const redirecting = useOfficeAdminRedirect({ workspace: 'newsletters' });
  const role = profile?.role ?? '';
  const canWrite = ['admin', 'teacher', 'school'].includes(role);

  const [items, setItems] = useState<Newsletter[]>([]);
  const [loading, setLoading] = useState(true);
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string; bad?: boolean; share?: string | null } | null>(null);
  const [view, setView] = useState<View>({ kind: 'list' });
  const [sending, setSending] = useState<Newsletter | null>(null);
  const [printing, setPrinting] = useState<{ title: string; content: string; date?: string | null } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/newsletters', { cache: 'no-store' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error);
      setItems(json.data ?? []);
      setProblem(null);
    } catch {
      // Never show "none yet" when the list simply did not load.
      setProblem('The newsletters could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { if (role) void load(); }, [role, load]);

  // “Write an article” on the Showcase page opens an empty one here.
  useEffect(() => { if (role === 'admin' && new URLSearchParams(window.location.search).get('write') === 'article') setView({ kind: 'edit', item: null, key: Date.now(), article: true }); }, [role]);

  const officeChanged = office?.notifyOfficeChange;
  const onSaved = useCallback((row: Newsletter) => {
    setItems((list) => list.some((n) => n.id === row.id) ? list.map((n) => n.id === row.id ? { ...n, ...row } : n) : [{ ...row, _can_edit: true }, ...list]);
  }, []);

  const open = (item: Newsletter) => {
    setNotice(null);
    if (canWrite && item._can_edit !== false) {
      setView({ kind: 'edit', item, key: Date.now() });
      return;
    }
    setView({ kind: 'read', item });
    if (item._unread) {
      setItems((list) => list.map((n) => n.id === item.id ? { ...n, _unread: false } : n));
      void fetch(`/api/newsletters/${item.id}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'viewed' }),
      }).catch(() => undefined);
    }
  };

  const change = async (item: Newsletter, request: RequestInit): Promise<Newsletter | true | null> => {
    setBusyId(item.id);
    setNotice(null);
    try {
      const res = await fetch(`/api/newsletters/${item.id}`, { headers: { 'Content-Type': 'application/json' }, ...request });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) { setNotice({ text: json.error || 'That did not work. Please try again.', bad: true }); return null; }
      officeChanged?.('newsletters');
      return json.data ?? true;
    } catch {
      setNotice({ text: 'That did not work. Check your internet and try again.', bad: true });
      return null;
    } finally {
      setBusyId(null);
    }
  };

  const copy = async (item: Newsletter) => {
    const row = await change(item, { method: 'PATCH', body: JSON.stringify({ action: 'copy' }) });
    if (row && row !== true) { onSaved(row); setView({ kind: 'edit', item: row, key: Date.now() }); }
  };
  const unschedule = async (item: Newsletter) => {
    const row = await change(item, { method: 'PATCH', body: JSON.stringify({ action: 'unschedule' }) });
    if (row && row !== true) { onSaved(row); setNotice({ text: 'It will not go out. It is a draft again.' }); } else void load();
  };
  const remove = async (item: Newsletter) => {
    const warning = `${item.status === 'published' ? ' People it was sent to will no longer see it.' : ''}${item.web_at ? ' It will also leave the website, and links to it will stop working.' : ''}`;
    if (!confirm(`Delete “${item.title}”?${warning} This cannot be undone.`)) return;
    if (await change(item, { method: 'DELETE' })) setItems((list) => list.filter((n) => n.id !== item.id));
  };

  if (redirecting || !role) {
    return <p className="flex min-h-[40vh] items-center justify-center text-sm text-muted-foreground">Opening newsletters…</p>;
  }

  return (
    <div className={office ? 'text-foreground' : `mx-auto max-w-6xl space-y-5 text-foreground ${MOBILE_PAGE_BOTTOM}`}>
      {!office && view.kind === 'list' && (
        <MobilePageHero badge="School news" title="Newsletters" icon={SpeakerWaveIcon}
          description={canWrite ? 'Write, print and send news to families, teachers and schools.' : 'News from your school and Rillcod.'} />
      )}
      {notice && view.kind === 'list' && (
        <div role="status" className={`mb-4 rounded-xl border px-4 py-3 text-sm font-medium ${notice.bad ? 'border-rose-500/40 bg-rose-500/10 text-rose-900 dark:text-rose-100' : 'border-emerald-600/40 bg-emerald-500/10 text-emerald-950 dark:text-emerald-100'}`}>
          {notice.text}
          {notice.share && <a href={notice.share} target="_blank" rel="noopener noreferrer" className={`${PRIMARY} mt-3 flex sm:inline-flex sm:ml-3 sm:mt-0`}>Share in the WhatsApp group</a>}
        </div>
      )}

      {view.kind === 'list' && (
        <NewsletterList items={items} loading={loading} problem={problem} canWrite={canWrite} isAdmin={role === 'admin'} busyId={busyId}
          onOpen={open} onNew={() => { setNotice(null); setView({ kind: 'edit', item: null, key: Date.now() }); }}
          onCopy={(item) => void copy(item)} onDelete={(item) => void remove(item)} onUnschedule={(item) => void unschedule(item)}
          onRetry={() => { setLoading(true); void load(); }} />
      )}
      {view.kind === 'edit' && (
        <NewsletterEditor key={view.key} newsletter={view.item} startArticle={view.article} isAdmin={role === 'admin'} inOffice={!!office} onSaved={onSaved}
          onBack={() => { setView({ kind: 'list' }); officeChanged?.('newsletters'); }}
          onSend={setSending} onPrint={(draft: NewsletterDraft) => setPrinting({ ...draft, date: view.item?.published_at })} />
      )}
      {view.kind === 'read' && (
        <article className="mx-auto max-w-2xl">
          <div className="mb-4 flex justify-between gap-3">
            <button type="button" onClick={() => setView({ kind: 'list' })} className={PLAIN}>Back</button>
            <button type="button" onClick={() => setPrinting({ title: view.item.title, content: view.item.content, date: view.item.published_at })} className={PLAIN}>Print or share</button>
          </div>
          <div className="rounded-2xl border border-border bg-card p-5 sm:p-8">
            <p className="text-sm text-muted-foreground">{showDate(view.item.published_at)}</p>
            <h1 className="mb-5 mt-1 break-words text-2xl font-bold leading-tight sm:text-3xl">{view.item.title}</h1>
            <NewsletterBody content={view.item.content} />
          </div>
        </article>
      )}

      {sending && (
        <NewsletterSendSheet newsletter={sending} onClose={() => setSending(null)} onSent={(message, sentTo) => {
          const share = sentTo ? newsLink({ ...sending, status: 'published', scheduled_target: sentTo }) : null;
          setSending(null);
          setNotice({ text: message, share });
          setView({ kind: 'list' });
          void load();
          officeChanged?.('newsletters');
        }} />
      )}
      {printing && <NewsletterPrintSheet page={{ ...printing, 
        // Rillcod staff write for Rillcod, whatever school their own account sits under.
        schoolName: role === 'school' ? (profile as { school_name?: string | null } | null)?.school_name : null,
      }} onClose={() => setPrinting(null)} />}
    </div>
  );
}
