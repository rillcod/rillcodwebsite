'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { addPiece, copyPart, movePart, pageInFrame, setAttribute, setStyle, setWords, takeAway } from '@/lib/lab/page-edit';

type Picked = { at: number; tag: string; words: boolean; color: string; back: string; size: number; middle: boolean; href: string };
type Said = { does: 'log' | 'error'; words: string; line?: number };
const TOOL = 'inline-flex min-h-11 shrink-0 items-center gap-2 rounded-lg border border-border bg-card px-3 text-sm font-semibold';
const WHAT: Record<string, string> = { h1: 'Big heading', h2: 'Heading', h3: 'Small heading', p: 'Words', a: 'Link', button: 'Button', img: 'Picture', li: 'List line', ul: 'List', ol: 'List', div: 'Box', section: 'Box', header: 'Top of the page', footer: 'Foot of the page', nav: 'Menu', main: 'Box', form: 'Form', input: 'Answer box', table: 'Table' };

/**
 * The learner's page, alive beside its code. "Change the page" lets them press any part and type,
 * colour, move or copy it; every change is written into their code, where they can see it.
 */
export function PagePreview({ code, onChange, onPicked, onWrong, onPicture }: {
  code: string; onChange?: (code: string) => void; onPicked?: (at: number | null) => void; onWrong?: (line: number | null) => void;
  /** Keeps a picture and gives back its address. */
  onPicture?: (file: File) => Promise<string>;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [changing, setChanging] = useState(false);
  const [phone, setPhone] = useState(false);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [said, setSaid] = useState<Said[]>([]);
  const [note, setNote] = useState('');
  const [again, setAgain] = useState(0);
  const [shown, setShown] = useState(code);
  /** Already on the screen, because the learner did it there. Drawing the page again would lose their place. */
  const here = useRef(code);
  const latest = useRef(code);
  const top = useRef(0);
  const place = useRef<number | null>(null);
  useEffect(() => { latest.current = code; }, [code]);

  useEffect(() => {
    if (code === here.current) return;
    const timer = setTimeout(() => { here.current = code; setSaid([]); onWrong?.(null); setShown(code); }, 500);
    return () => clearTimeout(timer);
  }, [code, onWrong]);

  // eslint-disable-next-line react-hooks/exhaustive-deps -- drawn again only when `shown`, the mode or `again` changes
  const page = useMemo(() => pageInFrame(shown, changing, place.current), [shown, changing, again]);
  const send = (lab: object) => frame.current?.contentWindow?.postMessage({ lab }, '*');
  const choose = useCallback((next: Picked | null) => { place.current = next?.at ?? null; setPicked(next); onPicked?.(next?.at ?? null); }, [onPicked]);
  /** The change is already on the page, so it is only written down. */
  const write = useCallback((next: string) => { if (next === latest.current) return; latest.current = next; here.current = next; onChange?.(next); }, [onChange]);
  const redraw = (next: string) => { latest.current = next; here.current = next; onChange?.(next); setShown(next); };

  useEffect(() => {
    const hear = (event: MessageEvent) => {
      const lab = event.data?.lab;
      if (!lab || event.source !== frame.current?.contentWindow) return;
      if (lab.does === 'scroll') top.current = Number(lab.y) || 0;
      else if (lab.does === 'log' || lab.does === 'error') {
        setSaid((old) => [...old, { does: lab.does, words: String(lab.words).slice(0, 400), line: Number(lab.line) || undefined }].slice(-30));
        if (lab.does === 'error' && lab.line) onWrong?.(Number(lab.line));
      } else if (lab.does === 'pick' && changing) { setNote(lab.made ? 'This part is made by the code. Change it in the code.' : ''); choose(lab.at >= 0 ? lab : null); }
      else if (lab.does === 'words' && changing) write(setWords(latest.current, Number(lab.at), String(lab.words)));
    };
    window.addEventListener('message', hear);
    return () => window.removeEventListener('message', hear);
  }, [changing, choose, write, onWrong]);

  const paint = (name: string, value: string) => { if (!picked) return; send({ does: 'style', at: picked.at, name, value }); write(setStyle(latest.current, picked.at, name, value)); };
  const bigger = (by: number) => { if (!picked) return; const size = Math.max(10, Math.min(96, Math.round(picked.size + by))); setPicked({ ...picked, size }); paint('font-size', `${size}px`); };
  const attribute = (name: string, value: string) => { if (!picked) return; send({ does: 'attr', at: picked.at, name, value }); write(setAttribute(latest.current, picked.at, name, value)); };
  const move = (by: -1 | 1) => { const moved = picked && movePart(latest.current, picked.at, by); if (!moved) return; place.current = moved.at; redraw(moved.html); };
  const addPicture = async (file: File) => {
    if (!onPicture) return;
    setNote('Adding your picture…');
    try {
      const link = await onPicture(file);
      if (picked?.tag === 'img') attribute('src', link); else redraw(addPiece(latest.current, `<img src="${link}" alt="Say what is in the picture" style="max-width:100%;border-radius:1rem">`, picked?.at ?? null));
      setNote('');
    } catch (error) { setNote(error instanceof Error && error.message ? error.message : 'The picture was not added. Please try again.'); }
  };
  const wrongs = said.filter((one) => one.does === 'error');

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-1.5 border-b border-border bg-card p-1.5">
        {onChange && <button type="button" aria-pressed={changing} onClick={() => { place.current = null; choose(null); setNote(''); here.current = latest.current; setShown(latest.current); setChanging(!changing); }} className={`min-h-11 rounded-lg px-4 text-sm font-bold ${changing ? 'bg-primary text-primary-foreground' : 'border border-primary text-primary'}`}>{changing ? 'Done' : 'Change the page'}</button>}
        <button type="button" aria-pressed={phone} onClick={() => setPhone(!phone)} className={`${TOOL} max-sm:hidden ${phone ? 'border-primary text-primary' : ''}`}>Phone size</button>
        <button type="button" onClick={() => { top.current = 0; setSaid([]); here.current = latest.current; setShown(latest.current); setAgain((n) => n + 1); }} className={TOOL}>Open it again</button>
      </div>
      {changing && (
        <div className="border-b border-border bg-primary/5 px-2 py-1.5">
          {!picked ? <p className="py-2.5 text-sm">{note || 'Press any part of the page. Type to change its words.'}</p> : (
            <>
              <p className="pb-1 text-sm font-semibold">{WHAT[picked.tag] ?? 'Part'}{note && <span className="font-normal"> {note}</span>}</p>
              <div role="group" aria-label="Change this part" className="flex gap-1.5 overflow-x-auto overscroll-x-contain pb-1 [scrollbar-width:none] sm:flex-wrap">
                {picked.tag !== 'img' && <label className={TOOL}><input type="color" value={picked.color || '#000000'} onChange={(event) => { setPicked({ ...picked, color: event.target.value }); paint('color', event.target.value); }} className="h-7 w-7 cursor-pointer rounded border-0 bg-transparent p-0" />Words</label>}
                {picked.tag !== 'img' && <label className={TOOL}><input type="color" value={picked.back || '#ffffff'} onChange={(event) => { setPicked({ ...picked, back: event.target.value }); paint('background-color', event.target.value); }} className="h-7 w-7 cursor-pointer rounded border-0 bg-transparent p-0" />Behind</label>}
                {picked.tag !== 'img' && <button type="button" onClick={() => bigger(-2)} className={TOOL}>Smaller</button>}
                {picked.tag !== 'img' && <button type="button" onClick={() => bigger(2)} className={TOOL}>Bigger</button>}
                {picked.tag !== 'img' && <button type="button" aria-pressed={picked.middle} onClick={() => { setPicked({ ...picked, middle: !picked.middle }); paint('text-align', picked.middle ? 'left' : 'center'); }} className={`${TOOL} ${picked.middle ? 'border-primary text-primary' : ''}`}>Middle</button>}
                {picked.tag === 'a' && <button type="button" onClick={() => { const to = window.prompt('Where should this link go?', picked.href); if (to) { attribute('href', to.trim()); setPicked({ ...picked, href: to.trim() }); } }} className={TOOL}>Where it goes</button>}
                {onPicture && <label className={`${TOOL} cursor-pointer`}>{picked.tag === 'img' ? 'Change picture' : 'Add a picture'}<input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void addPicture(file); }} /></label>}
                <button type="button" onClick={() => move(-1)} className={TOOL}>Up</button>
                <button type="button" onClick={() => move(1)} className={TOOL}>Down</button>
                <button type="button" onClick={() => redraw(copyPart(latest.current, picked.at))} className={TOOL}>Copy</button>
                <button type="button" onClick={() => { const next = takeAway(latest.current, picked.at); choose(null); redraw(next); }} className={`${TOOL} text-destructive`}>Take away</button>
              </div>
            </>
          )}
        </div>
      )}
      <div className={`flex min-h-0 flex-1 justify-center ${phone ? 'bg-muted p-3' : ''}`}>
        <iframe key={again} ref={frame} title="Your web page" sandbox="allow-scripts allow-modals allow-forms allow-popups allow-popups-to-escape-sandbox" srcDoc={page} onLoad={() => send({ does: 'scroll', y: top.current })}
          className={`h-full w-full border-0 bg-white ${phone ? 'max-w-[375px] rounded-2xl border border-border shadow-lg' : ''}`} />
      </div>
      {said.length > 0 && (
        <details className="max-h-40 overflow-y-auto border-t border-border bg-card text-sm" open={wrongs.length > 0 || undefined}>
          <summary className="min-h-11 cursor-pointer px-3 py-2.5 font-semibold">{wrongs.length ? `${wrongs.length} thing${wrongs.length === 1 ? '' : 's'} to fix` : 'What the page says'}</summary>
          <ul className="space-y-1 px-3 pb-3 font-mono text-[13px]">{said.map((one, i) => <li key={i} className={`break-words ${one.does === 'error' ? 'text-destructive' : ''}`}>{one.line ? `Line ${one.line}: ` : ''}{one.words}</li>)}</ul>
        </details>
      )}
    </div>
  );
}
