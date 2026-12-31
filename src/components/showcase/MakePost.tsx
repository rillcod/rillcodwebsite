'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ask, problemOf } from '@/components/showcase/AddToShowcase';
import { brandAssets } from '@/config/brand';
import type { Post } from '@/lib/showcase/posts';

type Choice = { id: string; name: string; post: Post };
type Place = 'whatsapp' | 'instagram';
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
export function MakePost({ item, onClose }: { item: string | null; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [choices, setChoices] = useState<Choice[] | null>(null);
  const [chosen, setChosen] = useState('');
  const [hasPhoto, setHasPhoto] = useState(false);
  const [usePhoto, setUsePhoto] = useState(false);
  const [place, setPlace] = useState<Place>('whatsapp');
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const post = choices?.find((one) => one.id === chosen)?.post;

  useEffect(() => { const dialog = box.current; dialog?.showModal(); return () => dialog?.close(); }, []);
  useEffect(() => {
    let here = true;
    ask(item ? `/api/showcase/post?item=${item}` : '/api/showcase/post?results=1').then((data) => {
      if (!here) return;
      const list: Choice[] = item ? [{ id: item, name: '', post: data.post }] : data.posts;
      setChoices(list); setHasPhoto(!!data.photo); setChosen(list[0]?.id ?? '');
    }).catch((error) => { if (here) setNote(problemOf(error)); });
    return () => { here = false; };
  }, [item]);
  useEffect(() => { if (post) setText(post[place]); }, [post, place]);
  useEffect(() => {
    if (!post || !canvas.current) return;
    void draw(canvas.current, post, usePhoto && item ? `/api/showcase/post?item=${item}&photo=1` : null).then((good) => { if (!good) { setNote('The photo could not be opened, so the post uses words only.'); setUsePhoto(false); } });
  }, [post, usePhoto, item]);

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
      } else if (place === 'whatsapp') {
        await save();
        window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
        setNote('WhatsApp is open with your words. The picture is in your downloads, ready to add.');
      } else {
        await save(); await copy();
        setNote('The picture is in your downloads and the words are copied. Open Instagram and make a new post.');
      }
    } catch (error) { if ((error as Error)?.name !== 'AbortError') setNote('It was not shared. Copy the words and save the picture instead.'); }
  };

  return (
    <dialog ref={box} aria-labelledby="post-title" onClose={onClose} className="m-auto max-h-[94dvh] w-[min(56rem,calc(100vw-1rem))] overflow-y-auto rounded-2xl border border-border bg-card p-0 text-foreground backdrop:bg-black/60">
      <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-border bg-card px-5 py-3">
        <h2 id="post-title" className="text-lg font-bold">Make a post</h2>
        <button type="button" onClick={() => box.current?.close()} className="min-h-11 px-2 text-sm font-semibold text-primary">Close</button>
      </div>
      <div className="space-y-4 p-5">
        {!choices && !note && <p role="status" className="text-[15px]">Writing the post…</p>}
        {choices && !post && <p className="text-[15px]">There are not enough published results yet. A post needs at least 10 learners, so nobody can guess who they are.</p>}
        {!choices && note && <p role="alert" className="text-[15px] font-medium">{note}</p>}
        {choices && post && (
          <>
            {choices.length > 1 && (
              <label className="block text-sm font-semibold">Which school?
                <select value={chosen} onChange={(event) => setChosen(event.target.value)} className="mt-1 min-h-11 w-full rounded-xl border border-border bg-background px-3 text-base font-normal">{choices.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}</select>
              </label>
            )}
            {!item && chosen !== 'all' && <p className="text-[15px]">This post names the school. Ask the school before you share it.</p>}
            <div className="grid gap-5 sm:grid-cols-[minmax(0,18rem)_minmax(0,1fr)]">
              <div>
                <canvas ref={canvas} role="img" aria-label={`Picture for the post: ${post.line}`} className="aspect-square w-full max-w-72 rounded-xl border border-border" />
                {hasPhoto && <label className="mt-3 flex items-start gap-3 text-[15px]"><input type="checkbox" checked={usePhoto} onChange={(event) => setUsePhoto(event.target.checked)} className="mt-0.5 h-5 w-5 shrink-0" /><span>Use the photo. The parents of every child in it agreed to WhatsApp and Instagram too.</span></label>}
              </div>
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2">{([['whatsapp', 'WhatsApp'], ['instagram', 'Instagram']] as const).map(([value, name]) => <button key={value} type="button" aria-pressed={place === value} onClick={() => setPlace(value)} className={`min-h-11 rounded-xl border text-sm font-semibold ${place === value ? 'border-primary bg-primary/10 text-primary' : 'border-border'}`}>{name}</button>)}</div>
                <label className="block text-sm font-semibold">Words. You can change them.
                  <textarea value={text} onChange={(event) => setText(event.target.value)} rows={11} className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-2 text-base font-normal" />
                </label>
              </div>
            </div>
            {note && <p role="status" className="text-[15px] font-medium">{note}</p>}
            <div className="flex flex-wrap gap-3">
              <button type="button" onClick={() => void share()} className="min-h-11 rounded-xl bg-primary px-6 text-sm font-semibold text-primary-foreground">Share on {place === 'whatsapp' ? 'WhatsApp' : 'Instagram'}</button>
              <button type="button" onClick={() => void copy()} className={PLAIN}>Copy the words</button>
              <button type="button" onClick={() => void save()} className={PLAIN}>Save the picture</button>
            </div>
            <p className="text-sm text-muted-foreground">Nothing is posted until you share it yourself. No learner is named.</p>
          </>
        )}
      </div>
    </dialog>
  );
}
