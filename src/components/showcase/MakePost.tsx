'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ask, problemOf } from '@/components/showcase/AddToShowcase';
import { brandAssets } from '@/config/brand';
import { useSocialLinks } from '@/hooks/useSocialLinks';
import { lettersIn, MOST, ownPost, PLACES, type Place, type Post } from '@/lib/showcase/posts';

type Choice = { id: string; name: string; post: Post };
/** What the post is about: work on the Showcase, an article, a term's results, or the office's own words. */
export type PostAbout = { kind: 'work' | 'article'; id: string } | { kind: 'results' | 'own' };
const NAMES: Record<Place, string> = { whatsapp: 'WhatsApp', tiktok: 'TikTok', instagram: 'Instagram', facebook: 'Facebook', x: 'X', threads: 'Threads', linkedin: 'LinkedIn' };
/** Places that open with the words already written. The others open our page, and the words are pasted. */
const WRITE_IN: Partial<Record<Place, (text: string) => string>> = {
  whatsapp: (text) => `https://wa.me/?text=${encodeURIComponent(text)}`,
  x: (text) => `https://x.com/intent/post?text=${encodeURIComponent(text)}`,
  threads: (text) => `https://www.threads.com/intent/post?text=${encodeURIComponent(text)}`,
};
const SIZE = 1080;
const PLAIN = 'inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-card px-5 text-sm font-semibold text-foreground hover:border-primary disabled:opacity-50';

const picture = (src: string) => new Promise<HTMLImageElement | null>((done) => { const image = new Image(); image.onload = () => done(image); image.onerror = () => done(null); image.src = src; });

/** Words cut into lines that fit, at the biggest size that keeps them all. */
function fit(pen: CanvasRenderingContext2D, words: string, width: number, height: number, biggest: number): { size: number; lines: string[] } {
  for (let size = biggest; ; size -= 6) {
    pen.font = `800 ${size}px system-ui, "Segoe UI", Roboto, sans-serif`;
    const lines: string[] = [];
    let line = '';
    for (const word of words.split(/\s+/)) {
      const longer = line ? `${line} ${word}` : word;
      if (line && pen.measureText(longer).width > width) { lines.push(line); line = word; } else line = longer;
    }
    lines.push(line);
    if (size <= 40 || (lines.length * size * 1.15 <= height && lines.every((one) => pen.measureText(one).width <= width))) return { size, lines };
  }
}

/** A square picture for the post: the words on our colours, or a photo the parents agreed to. */
async function draw(canvas: HTMLCanvasElement, post: Post, photo: string | null): Promise<boolean> {
  const pen = canvas.getContext('2d');
  if (!pen) return false;
  const [logo, shot] = await Promise.all([picture(brandAssets.logo), photo ? picture(photo) : null]);
  canvas.width = SIZE; canvas.height = SIZE;
  pen.fillStyle = '#0b2a5b'; pen.fillRect(0, 0, SIZE, SIZE);
  const foot = 150, top = shot ? 760 : 0;
  if (shot) {
    const scale = Math.max(SIZE / shot.width, top / shot.height), wide = SIZE / scale, high = top / scale;
    pen.drawImage(shot, (shot.width - wide) / 2, (shot.height - high) / 2, wide, high, 0, 0, SIZE, top);
  } else {
    pen.fillStyle = '#f59e0b'; pen.fillRect(80, 170, 120, 14);
  }
  pen.fillStyle = '#ffffff'; pen.textBaseline = 'top';
  const from = shot ? top + 20 : 230, space = SIZE - foot - from - 20;
  const { size, lines } = fit(pen, post.line, SIZE - 160, space, shot ? 68 : 124);
  lines.forEach((line, at) => pen.fillText(line, 80, from + at * size * 1.15));
  pen.fillRect(0, SIZE - foot, SIZE, foot);
  if (logo) { const wide = Math.min(260, (90 * logo.width) / logo.height); pen.drawImage(logo, 80, SIZE - foot + 30, wide, (wide * logo.height) / logo.width); }
  pen.fillStyle = '#0b2a5b'; pen.font = '700 40px system-ui, "Segoe UI", Roboto, sans-serif'; pen.textAlign = 'right'; pen.textBaseline = 'middle';
  pen.fillText('www.rillcod.com', SIZE - 80, SIZE - foot / 2);
  pen.textAlign = 'left';
  return !photo || !!shot;
}

/** A post to read, change and share. It goes nowhere until the person presses share and chooses where. */
export function MakePost({ about, onClose }: { about: PostAbout; onClose: () => void }) {
  const item = about.kind === 'work' ? about.id : null;
  const article = about.kind === 'article' ? about.id : null;
  const own = about.kind === 'own';
  const pages = useSocialLinks();
  const box = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [choices, setChoices] = useState<Choice[] | null>(null);
  const [chosen, setChosen] = useState('');
  const [hasPhoto, setHasPhoto] = useState(false);
  const [usePhoto, setUsePhoto] = useState(false);
  const [place, setPlace] = useState<Place>('whatsapp');
  // Words changed for one place stay as they are when you look at another.
  const [changed, setChanged] = useState<Partial<Record<Place, string>>>({});
  const [opened, setOpened] = useState<Place[]>([]);
  const [mine, setMine] = useState({ heading: '', words: '', link: '' });
  const [photo, setPhoto] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const post = choices?.find((one) => one.id === chosen)?.post;
  const text = changed[place] ?? post?.words[place] ?? '';
  const over = MOST[place] ? lettersIn(text, place) - MOST[place]! : 0;
  // WhatsApp, and each of our pages named in Settings.
  const places = PLACES.filter((one) => one === 'whatsapp' || pages.some((page) => page.place === one));
  const photoFrom = item ? `/api/showcase/post?item=${item}&photo=1` : photo;

  useEffect(() => { const dialog = box.current; dialog?.showModal(); return () => dialog?.close(); }, []);
  useEffect(() => {
    if (own) return;
    let here = true;
    ask(item ? `/api/showcase/post?item=${item}` : article ? `/api/showcase/post?article=${article}` : '/api/showcase/post?results=1').then((data) => {
      if (!here) return;
      const list: Choice[] = data.posts ?? [{ id: 'this', name: '', post: data.post }];
      setChoices(list); setHasPhoto(!!data.photo); setChosen(list[0]?.id ?? '');
    }).catch((error) => { if (here) setNote(problemOf(error)); });
    return () => { here = false; };
  }, [item, article, own]);
  useEffect(() => { setChanged({}); setOpened([]); }, [post]);
  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo); }, [photo]);
  useEffect(() => {
    if (!post || !canvas.current) return;
    void draw(canvas.current, post, usePhoto ? photoFrom : null).then((good) => { if (!good) { setNote('The photo could not be opened, so the post uses words only.'); setUsePhoto(false); } });
  }, [post, usePhoto, photoFrom]);

  const file = useCallback(() => new Promise<File | null>((done) => { if (!canvas.current) { done(null); return; } canvas.current.toBlob((blob) => done(blob && new File([blob], 'rillcod-post.jpg', { type: 'image/jpeg' })), 'image/jpeg', 0.92); }), []);
  const copy = () => navigator.clipboard.writeText(text).then(() => setNote('The words are copied.'), () => setNote('They were not copied. Please select the words and copy them.'));
  const save = async () => {
    const made = await file();
    if (!made) { setNote('The picture could not be saved.'); return; }
    const link = document.createElement('a'); link.href = URL.createObjectURL(made); link.download = made.name; link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  };
  const share = async () => {
    const made = await file();
    const whole = { text, ...(made ? { files: [made] } : {}) };
    try {
      if (made && navigator.canShare?.(whole)) {
        // Some apps take the picture and drop the words, so the words are ready to paste too.
        await navigator.clipboard?.writeText(text).catch(() => undefined);
        await navigator.share(whole);
        setNote('If the words are missing, press and hold in the post and choose paste.');
      } else {
        const written = WRITE_IN[place]?.(text);
        const page = pages.find((one) => one.place === place)?.href;
        await save();
        if (!written) await navigator.clipboard?.writeText(text).catch(() => undefined);
        if (written ?? page) window.open(written ?? page, '_blank', 'noopener');
        setNote(written ? `${NAMES[place]} is open with your words. The picture is in your downloads, ready to add.` : `Your ${NAMES[place]} page is open. The words are copied and the picture is in your downloads. Start a new post, paste the words and add the picture.`);
      }
      setOpened((now) => (now.includes(place) ? now : [...now, place]));
    } catch (error) { if ((error as Error)?.name !== 'AbortError') setNote('It was not shared. Copy the words and save the picture instead.'); }
  };
  const makeOwn = () => { setNote(''); setChoices([{ id: 'this', name: '', post: ownPost(mine.heading, mine.words, mine.link) }]); setChosen('this'); setHasPhoto(!!photo); if (!photo) setUsePhoto(false); };
  const BOX = 'mt-1 w-full rounded-xl border border-border bg-background px-3 py-2 text-base font-normal';

  return (
    <dialog ref={box} aria-labelledby="post-title" onClose={onClose} className="m-auto max-h-[94dvh] w-[min(56rem,calc(100vw-1rem))] overflow-y-auto rounded-2xl border border-border bg-card p-0 text-foreground backdrop:bg-black/60">
      <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-border bg-card px-5 py-3">
        <h2 id="post-title" className="text-lg font-bold">Make a post</h2>
        <button type="button" onClick={() => box.current?.close()} className="min-h-11 px-2 text-sm font-semibold text-primary">Close</button>
      </div>
      <div className="space-y-4 p-5">
        {own && !choices && (
          <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); makeOwn(); }}>
            <label className="block text-sm font-semibold">Headline. It goes on the picture too.<input value={mine.heading} maxLength={90} required onChange={(event) => setMine((now) => ({ ...now, heading: event.target.value }))} className={`${BOX} min-h-11`} /></label>
            <label className="block text-sm font-semibold">What do you want to say?<textarea value={mine.words} required rows={6} onChange={(event) => setMine((now) => ({ ...now, words: event.target.value }))} className={BOX} /></label>
            <label className="block text-sm font-semibold">Link (you can leave this empty)<input type="url" value={mine.link} placeholder="https://" onChange={(event) => setMine((now) => ({ ...now, link: event.target.value }))} className={`${BOX} min-h-11`} /></label>
            <label className="block text-sm font-semibold">Photo (you can leave this empty)<input type="file" accept="image/*" onChange={(event) => { const picked = event.target.files?.[0]; setUsePhoto(false); setPhoto(picked ? URL.createObjectURL(picked) : null); }} className={`${BOX} min-h-11`} /></label>
            <button type="submit" className="min-h-11 rounded-xl bg-primary px-6 text-sm font-semibold text-primary-foreground">Make the post</button>
          </form>
        )}
        {!own && !choices && !note && <p role="status" className="text-[15px]">Writing the post…</p>}
        {choices && !post && <p className="text-[15px]">There are not enough published results yet. A post needs at least 10 learners, so nobody can guess who they are.</p>}
        {!choices && note && <p role="alert" className="text-[15px] font-medium">{note}</p>}
        {choices && post && (
          <>
            {choices.length > 1 && (
              <label className="block text-sm font-semibold">Which school?
                <select value={chosen} onChange={(event) => setChosen(event.target.value)} className="mt-1 min-h-11 w-full rounded-xl border border-border bg-background px-3 text-base font-normal">{choices.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}</select>
              </label>
            )}
            {about.kind === 'results' && chosen !== 'all' && <p className="text-[15px]">This post names the school. Ask the school before you share it.</p>}
            <div className="grid gap-5 sm:grid-cols-[minmax(0,18rem)_minmax(0,1fr)]">
              <div>
                <canvas ref={canvas} role="img" aria-label={`Picture for the post: ${post.line}`} className="aspect-square w-full max-w-72 rounded-xl border border-border" />
                {hasPhoto && <label className="mt-3 flex items-start gap-3 text-[15px]"><input type="checkbox" checked={usePhoto} onChange={(event) => setUsePhoto(event.target.checked)} className="mt-0.5 h-5 w-5 shrink-0" /><span>Use the photo. The parents of every child in it agreed to social media too.</span></label>}
              </div>
              <div className="space-y-3">
                <div role="group" aria-label="Where to post" className="flex flex-wrap gap-2">{places.map((value) => <button key={value} type="button" aria-pressed={place === value} onClick={() => { setPlace(value); setNote(''); }} className={`min-h-11 rounded-xl border px-3 text-sm font-semibold ${place === value ? 'border-primary bg-primary/10 text-primary' : 'border-border'}`}>{NAMES[value]}{opened.includes(value) && <span className="ml-1 text-emerald-700 dark:text-emerald-300">✓<span className="sr-only"> opened already</span></span>}</button>)}</div>
                <label className="block text-sm font-semibold">Words. You can change them.
                  <textarea value={text} onChange={(event) => { const typed = event.target.value; setChanged((now) => ({ ...now, [place]: typed })); }} rows={11} className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-2 text-base font-normal" />
                </label>
                {over > 0 && <p role="alert" className="text-[15px] font-medium text-rose-700 dark:text-rose-300">Too long for {NAMES[place]}. Take out {over} {over === 1 ? 'letter' : 'letters'}.</p>}
              </div>
            </div>
            {note && <p role="status" className="text-[15px] font-medium">{note}</p>}
            <div className="flex flex-wrap gap-3">
              <button type="button" disabled={over > 0} onClick={() => void share()} className="min-h-11 rounded-xl bg-primary px-6 text-sm font-semibold text-primary-foreground disabled:opacity-50">Share on {NAMES[place]}</button>
              <button type="button" onClick={() => void copy()} className={PLAIN}>Copy the words</button>
              <button type="button" onClick={() => void save()} className={PLAIN}>Save the picture</button>
              {own && <button type="button" onClick={() => { setChoices(null); setNote(''); }} className={PLAIN}>Change what it says</button>}
            </div>
            <p className="text-sm text-muted-foreground">{own ? 'Nothing is posted until you share it yourself. Please do not name a child.' : 'Nothing is posted until you share it yourself. No learner is named.'}</p>
          </>
        )}
      </div>
    </dialog>
  );
}
