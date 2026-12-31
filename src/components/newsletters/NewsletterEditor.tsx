'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { unfilledGaps } from '@/lib/newsletters/document';
import { ARTICLE_IDEAS, articleProblem } from '@/lib/newsletters/article';
import { askFor, GapFields } from '@/components/messages/GapFields';
import { fillGaps, NEWSLETTER_STARTERS, sayGap } from '@/lib/messages/ready';
import { NewsletterTypingPage, type TypingPageHandle } from './NewsletterTypingPage';
import { articleLink, articlePostLink, FIELD, PLAIN, PRIMARY, PURPOSE_LABELS, showDate, statusOf, type Newsletter, type NewsletterPurpose } from './types';

export type NewsletterDraft = Pick<Newsletter, 'title' | 'content'> & { purpose: NewsletterPurpose };
const same = (a: NewsletterDraft, b: NewsletterDraft) => a.title === b.title && a.content === b.content && a.purpose === b.purpose;

export function NewsletterEditor({ newsletter, isAdmin, startArticle = false, inOffice, onSaved, onBack, onSend, onPrint }: {
  /** Null for a new one. */
  newsletter: Newsletter | null;
  isAdmin: boolean;
  /** Opened to write an article for the public website. */
  startArticle?: boolean;
  /** The office center scrolls above the phone's bottom menu; other pages scroll behind it. */
  inOffice: boolean;
  onSaved: (saved: Newsletter) => void;
  onBack: () => void;
  onSend: (saved: Newsletter) => void;
  onPrint: (draft: NewsletterDraft) => void;
}) {
  const [draft, setDraft] = useState<NewsletterDraft>({
    title: newsletter?.title ?? '', content: newsletter?.content ?? '', purpose: newsletter?.purpose ?? 'service',
  });
  const [saved, setSaved] = useState<Newsletter | null>(newsletter);
  const [savedDraft, setSavedDraft] = useState<NewsletterDraft>(draft);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [undo, setUndo] = useState<NewsletterDraft | null>(null);
  const [ai, setAi] = useState({ topic: '', tone: 'warm and professional', audience: startArticle ? 'website' : 'parents' });
  const [writing, setWriting] = useState(false);
  const [aiProblem, setAiProblem] = useState<string | null>(null);
  const [facts, setFacts] = useState<Record<string, string>>({});
  const [typedGaps, setTypedGaps] = useState<Record<string, string>>({});
  const [filling, setFilling] = useState(false);
  const [own, setOwn] = useState(startArticle);
  const [article, setArticle] = useState(startArticle || !!newsletter?.web_at);
  const [moving, setMoving] = useState(false);

  useEffect(() => {
    let here = true;
    // Without the facts the layouts still work; the gaps are then typed by hand.
    void fetch('/api/ready-messages', { cache: 'no-store' }).then((res) => (res.ok ? res.json() : null)).then((json) => { if (here && json) setFacts(json.facts ?? {}); }).catch(() => undefined);
    return () => { here = false; };
  }, []);

  const typing = useRef<TypingPageHandle>(null);
  const latest = useRef({ draft, saved, savedDraft });
  const queue = useRef<Promise<Newsletter | null>>(Promise.resolve(newsletter));
  useEffect(() => { latest.current = { draft, saved, savedDraft }; }, [draft, saved, savedDraft]);

  const status = saved ? statusOf(saved) : 'draft';
  const page = saved ? articleLink(saved) : null;
  const live = status !== 'draft' || !!page;
  const changed = !same(draft, savedDraft);
  const gaps = unfilledGaps(draft.title, draft.content);
  const words = draft.content.split(/\s+/).filter(Boolean).length;

  /** One save at a time, so a slow connection cannot create the same newsletter twice. */
  const save = useCallback((): Promise<Newsletter | null> => {
    const run = async (): Promise<Newsletter | null> => {
      const { draft: now, saved: current, savedDraft: last } = latest.current;
      if (!now.title.trim()) { setProblem('Give the newsletter a title first.'); return null; }
      if (current && same(now, last)) return current;
      setSaving(true);
      setProblem(null);
      try {
        const res = await fetch('/api/newsletters', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: current?.id, ...now }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json.data) { setProblem(json.error || 'It could not be saved. Your words are still here.'); return null; }
        const row: Newsletter = { ...current, ...json.data };
        latest.current = { ...latest.current, saved: row, savedDraft: now };
        setSaved(row);
        setSavedDraft(now);
        onSaved(row);
        return row;
      } catch {
        setProblem('No internet. Your words are still here. Please save again.');
        return null;
      } finally {
        setSaving(false);
      }
    };
    queue.current = queue.current.then(run, run);
    return queue.current;
  }, [onSaved]);

  // A draft saves itself. Something families can already see only changes when you say so.
  useEffect(() => {
    if (live || !changed || !draft.title.trim()) return;
    const timer = setTimeout(() => { void save(); }, 2000);
    return () => clearTimeout(timer);
  }, [draft, live, changed, save]);

  // Moving to another screen keeps the last words of a draft too.
  useEffect(() => () => {
    const { draft: now, saved: current, savedDraft: last } = latest.current;
    if (now.title.trim() && !same(now, last) && (!current || (statusOf(current) === 'draft' && !current.web_at))) void save();
  }, [save]);

  useEffect(() => {
    if (!changed) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [changed]);

  const type = useCallback((content: string) => setDraft((d) => ({ ...d, content })), []);

  const back = async () => {
    if (changed && (draft.title.trim() || draft.content.trim())) {
      if (live) {
        if (!confirm('Leave without saving your changes?')) return;
      } else if (!(await save()) && !confirm('This could not be saved. Leave and lose what you wrote?')) return;
    }
    onBack();
  };

  /** Replaces the words but keeps the earlier ones for Undo. */
  const replaceWords = (title: string, content: string) => {
    const now = latest.current.draft;
    setUndo(now.content.trim() ? now : null);
    setDraft({ ...now, title: title || now.title, content });
  };

  const applyLayout = (starter: (typeof NEWSLETTER_STARTERS)[number]) => replaceWords(fillGaps(starter.title, facts), fillGaps(starter.content, facts));
  const fillIn = () => {
    const words = Object.fromEntries(gaps.map((gap) => [gap, sayGap(gap, typedGaps[gap] ?? '')]));
    replaceWords(fillGaps(draft.title, words), fillGaps(draft.content, words));
    setTypedGaps({}); setFilling(false);
  };
  const choosing = !newsletter && !saved && !own && !draft.title && !draft.content.trim();

  const askAi = async (correct: boolean) => {
    const sent = latest.current.draft;
    setWriting(true);
    setAiProblem(null);
    try {
      const res = await fetch('/api/ai/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(correct ? { type: 'newsletter', topic: sent.title || 'Newsletter', currentContent: sent.content } : { type: 'newsletter', ...ai }),
      });
      const json = await res.json().catch(() => ({}));
      const content = String(json.data?.content || json.data?.body || json.data?.text || '').trim();
      if (!res.ok || !content) { setAiProblem(json.error || 'Nothing came back. Please try again, or write it yourself.'); return; }
      if (latest.current.draft.content !== sent.content) { setAiProblem('You kept typing, so your words were left alone. Press it again when you are ready.'); return; }
      if (correct && content.length < sent.content.length * 0.6) { setAiProblem('Part of the newsletter was missing from the answer, so nothing was changed. Please try again.'); return; }
      replaceWords(String(json.data.title || json.data.headline || '').replace(/[#*]/g, '').trim(), content);
    } catch {
      setAiProblem('The AI could not be reached. Check your internet, or write it yourself.');
    } finally {
      setWriting(false);
    }
  };

  /** On or off the public website. What is on the screen is saved first, so the page shows these words. */
  const toWebsite = async (on: boolean) => {
    const now = latest.current.draft;
    const wrong = on ? articleProblem(now.title, now.content) : null;
    if (wrong) { setProblem(wrong); return; }
    if (on && !confirm('Put this on the public website? Anyone can read it. It must not name a child, and every fact in it must be true.')) return;
    if (!on && !confirm('Take this off the website? Links people already have will stop working until you put it back.')) return;
    setMoving(true);
    try {
      const row = on ? await save() : saved;
      if (!row) return;
      setProblem(null);
      const res = await fetch(`/api/newsletters/${row.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: on ? 'website' : 'offline' }) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.data) { setProblem(json.error || 'The website was not changed. Please try again.'); return; }
      const next: Newsletter = { ...row, ...json.data };
      latest.current = { ...latest.current, saved: next };
      setSaved(next); onSaved(next); setArticle(true);
    } catch {
      setProblem('No internet. The website was not changed.');
    } finally {
      setMoving(false);
    }
  };

  const send = async () => {
    const row = await save();
    if (row) onSend(row);
  };

  if (choosing) return (
    <div className="space-y-4">
      <button type="button" onClick={onBack} className={PLAIN}>Back</button>
      <h2 className="text-lg font-bold">What is the newsletter about?</h2>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {NEWSLETTER_STARTERS.map((starter) => (
          <button key={starter.id} type="button" onClick={() => applyLayout(starter)} className="min-h-20 touch-manipulation rounded-2xl border border-border bg-card p-4 text-left hover:bg-muted">
            <span className="block font-bold">{starter.label}</span><span className="mt-1 block text-sm text-muted-foreground">{starter.about}</span>
          </button>
        ))}
        {isAdmin && (
          <button type="button" onClick={() => { setOwn(true); setArticle(true); setAi((a) => ({ ...a, audience: 'website' })); }} className="min-h-20 touch-manipulation rounded-2xl border border-border bg-card p-4 text-left hover:bg-muted">
            <span className="block font-bold">Article for the website</span><span className="mt-1 block text-sm text-muted-foreground">Anyone can find it on Google</span>
          </button>
        )}
        <button type="button" onClick={() => setOwn(true)} className="min-h-20 touch-manipulation rounded-2xl border border-dashed border-border p-4 text-left hover:bg-muted">
          <span className="block font-bold">Something else</span><span className="mt-1 block text-sm text-muted-foreground">Start with an empty page</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <button type="button" onClick={() => void back()} className={PLAIN}>Back</button>
        <p role="status" className="text-right text-sm text-muted-foreground">
          {saving ? 'Saving…' : changed ? (live ? 'Not saved yet' : 'Saves by itself') : saved ? 'Saved' : ''}
        </p>
      </div>

      {status !== 'draft' && (
        <p className="rounded-xl border border-sky-500/40 bg-sky-500/10 px-4 py-3 text-sm text-sky-950 dark:text-sky-100">
          {status === 'scheduled'
            ? `This goes out on ${showDate(saved?.scheduled_for, true)}. Changes you save before then are included.`
            : 'This has been sent. Changes you save will show in the portal, but emails already sent stay the same.'}
        </p>
      )}
      {page && <p className="rounded-xl border border-emerald-600/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-950 dark:text-emerald-100">This is on the public website. Changes show there when you press Save.</p>}
      {problem && <p role="alert" className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-900 dark:text-rose-100">{problem}</p>}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="min-w-0 rounded-2xl border border-border bg-card">
          <div className="border-b border-border px-5 py-4 sm:px-8">
            <label className="block text-sm font-medium text-muted-foreground" htmlFor="newsletter-title">Title</label>
            <textarea id="newsletter-title" value={draft.title} maxLength={160} rows={draft.title.length > 26 ? 2 : 1} onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value.replace(/\n/g, ' ') }))} placeholder="What is it about?"
              className="mt-1 w-full resize-none !border-0 !bg-transparent !p-0 text-xl font-bold leading-snug text-foreground placeholder:font-normal placeholder:text-muted-foreground focus:outline-none sm:text-2xl" />
          </div>
          <NewsletterTypingPage handle={typing} value={draft.content} onChange={type}
            stickyTop={inOffice ? 'top-[60px] lg:top-0' : 'top-[var(--app-header-height)] md:top-0'} />
          <p className="border-t border-border px-4 py-3 text-sm text-muted-foreground">
            {words} {words === 1 ? 'word' : 'words'}{words > (article ? 1200 : 550) && ' · long to read on a phone'}
          </p>
        </div>

        <aside className={`space-y-4 ${article && !draft.content.trim() ? 'order-first lg:order-none' : ''}`}>
          {isAdmin && page && saved && (
            <div className="space-y-2 rounded-2xl border border-border bg-card p-4">
              <p className="text-sm font-semibold">On the website since {showDate(saved.web_at)}</p>
              <a href={articlePostLink(saved.id)} className={`${PRIMARY} w-full`}>Make a post about it</a>
              <a href={page} target="_blank" rel="noopener" className={`${PLAIN} w-full`}>Open the page</a>
              <button type="button" disabled={moving} onClick={() => void toWebsite(false)} className={`${PLAIN} w-full`}>Take off the website</button>
            </div>
          )}
          {isAdmin && !page && !article && (
            <div className="rounded-2xl border border-border bg-card p-4">
              <button type="button" disabled={moving || saving || !draft.content.trim()} onClick={() => void toWebsite(true)} className={`${PLAIN} w-full`}>Put on the website too</button>
            </div>
          )}
          <div className={`space-y-2 rounded-2xl border border-border bg-card p-4 ${draft.content.trim() ? '' : 'hidden lg:block'}`}>
            <button type="button" disabled={writing || !draft.content.trim()} onClick={() => void askAi(true)} className={`${PLAIN} w-full`}>{writing ? 'Working…' : 'Correct spelling and grammar'}</button>
            {aiProblem && <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">{aiProblem}</p>}
          </div>
          {undo && (
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4 text-sm">
              <span>Your earlier words were replaced.</span>
              <button type="button" className={PLAIN} onClick={() => { setDraft(undo); setUndo(null); }}>Undo</button>
            </div>
          )}
          {!article && <details className="rounded-2xl border border-border bg-card">
            <summary className="flex min-h-12 cursor-pointer items-center px-4 text-sm font-semibold">Ready layouts</summary>
            <div className="grid grid-cols-2 gap-2 p-4 pt-0 lg:grid-cols-1">
              {NEWSLETTER_STARTERS.map((starter) => (
                <button key={starter.id} type="button" onClick={() => applyLayout(starter)} className={`${PLAIN} !justify-start text-left`}>{starter.label}</button>
              ))}
            </div>
          </details>}
          <details open={article && !newsletter ? true : undefined} className="rounded-2xl border border-border bg-card">
            <summary className="flex min-h-12 cursor-pointer items-center px-4 text-sm font-semibold">Write with AI</summary>
            <div className="space-y-3 p-4 pt-0">
              {ai.audience === 'website' && !ai.topic.trim() && (
                <div className="space-y-1">
                  <p className="text-sm font-medium">Ideas</p>
                  {ARTICLE_IDEAS.map((idea) => <button key={idea} type="button" onClick={() => setAi((a) => ({ ...a, topic: idea }))} className="min-h-11 w-full touch-manipulation rounded-xl border border-border px-3 py-2 text-left text-sm hover:bg-muted">{idea}</button>)}
                </div>
              )}
              <label className="block space-y-1 text-sm font-medium">{ai.audience === 'website' ? 'What is the article about?' : 'What should it say?'}
                <textarea value={ai.topic} onChange={(e) => setAi((a) => ({ ...a, topic: e.target.value }))} rows={4} placeholder="Give the real facts: what, when and where." className={`${FIELD} resize-y`} />
              </label>
              <div className="grid grid-cols-2 gap-2 lg:grid-cols-1">
                <label className="space-y-1 text-sm font-medium">For
                  <select value={ai.audience} onChange={(e) => setAi((a) => ({ ...a, audience: e.target.value }))} className={FIELD}>
                    <option value="parents">Parents</option><option value="students">Students</option><option value="parents, students, teachers and schools">Everyone</option>{isAdmin && <option value="website">Website readers</option>}
                  </select>
                </label>
                <label className="space-y-1 text-sm font-medium">Tone
                  <select value={ai.tone} onChange={(e) => setAi((a) => ({ ...a, tone: e.target.value }))} className={FIELD}>
                    <option value="warm and professional">Warm</option><option value="formal and respectful">Formal</option><option value="lively and cheerful">Lively</option>
                  </select>
                </label>
              </div>
              <button type="button" disabled={writing || !ai.topic.trim()} onClick={() => void askAi(false)} className={`${PLAIN} w-full`}>{writing ? 'Writing…' : 'Write it'}</button>
            </div>
          </details>
          <label className="block space-y-1 rounded-2xl border border-border bg-card p-4 text-sm font-semibold">Type
            <select value={draft.purpose} onChange={(e) => setDraft((d) => ({ ...d, purpose: e.target.value as NewsletterPurpose }))} className={FIELD}>
              {(Object.keys(PURPOSE_LABELS) as NewsletterPurpose[]).filter((key) => key !== 'marketing' || isAdmin).map((key) => <option key={key} value={key}>{PURPOSE_LABELS[key]}</option>)}
            </select>
            {draft.purpose === 'marketing' && <span className="block pt-1 font-normal text-muted-foreground">Only people who agreed to marketing will get it.</span>}
          </label>
        </aside>
      </div>

      <div className={`sticky z-20 -mx-1 ${inOffice ? 'bottom-0' : 'bottom-[var(--app-bottom-nav-height)] md:bottom-0'} rounded-t-2xl border border-border bg-background/95 p-3 backdrop-blur`}>
        {gaps.length > 0 && (
          filling ? (
            <form className="mb-3 max-h-[45dvh] space-y-3 overflow-y-auto" onSubmit={(event) => { event.preventDefault(); fillIn(); }}>
              <GapFields gaps={gaps} values={typedGaps} onChange={(gap, typed) => setTypedGaps((now) => ({ ...now, [gap]: typed }))} />
              <div className="flex gap-2"><button type="submit" className={PRIMARY}>Put them in</button><button type="button" className={PLAIN} onClick={() => setFilling(false)}>Close</button></div>
            </form>
          ) : (
            <div className="mb-2 flex items-center gap-2 overflow-x-auto scrollbar-hide">
              <button type="button" onClick={() => setFilling(true)} className="min-h-11 shrink-0 touch-manipulation rounded-xl bg-amber-500 px-4 text-sm font-semibold text-slate-950">Fill in {gaps.length} {gaps.length === 1 ? 'gap' : 'gaps'}</button>
              {gaps.map((gap) => (
                <button key={gap} type="button" onClick={() => typing.current?.goToGap(gap)} className="min-h-11 shrink-0 touch-manipulation rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 text-sm font-medium text-amber-950 dark:text-amber-100">{askFor(gap)}</button>
              ))}
            </div>
          )
        )}
        <div className="flex gap-2 sm:justify-end">
          <button type="button" disabled={!draft.content.trim()} onClick={() => onPrint(draft)} className={`${PLAIN} flex-1 !px-2 sm:flex-none sm:!px-4`}>Print or share</button>
          {live && <button type="button" disabled={!changed || saving} onClick={() => void save()} className={`${PLAIN} flex-1 !px-2 sm:flex-none sm:!px-4`}>Save</button>}
          {isAdmin && article && !page && <button type="button" disabled={!draft.title.trim() || !draft.content.trim() || gaps.length > 0 || saving || moving} onClick={() => void toWebsite(true)} className={`${PRIMARY} flex-1 sm:flex-none`}>{moving ? 'Working…' : 'Put on the website'}</button>}
          <button type="button" disabled={!draft.title.trim() || !draft.content.trim() || gaps.length > 0 || saving} onClick={() => void send()} className={`${article ? PLAIN : PRIMARY} flex-1 sm:flex-none`}>
            {article && status === 'draft' ? 'Send as newsletter' : status === 'published' ? 'Send again' : status === 'scheduled' ? 'Change sending' : 'Send'}
          </button>
        </div>
      </div>
    </div>
  );
}
