'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ask, problemOf } from '@/components/showcase/AddToShowcase';
import { brandAssets } from '@/config/brand';
import { clipPath } from '@/lib/lab/site';
import { useSocialLinks } from '@/hooks/useSocialLinks';
import type { AutoPage, Outcome } from '@/lib/social/buffer';
import { lettersIn, MOST, ownPost, PLACES, type Place, type Post } from '@/lib/showcase/posts';

type Choice = { id: string; name: string; post: Post };
/** What the post is about: work on the Showcase, an article, a term's results, or the office's own words. */
export type PostAbout = { kind: 'work' | 'article'; id: string } | { kind: 'results' | 'own' };
const NAMES: Record<Place, string> = { whatsapp: 'WhatsApp', tiktok: 'TikTok', instagram: 'Instagram', facebook: 'Facebook', x: 'X', threads: 'Threads', linkedin: 'LinkedIn' };
type Went = { state: 'going' | 'posted' | 'failed'; link?: string | null; problem?: string | null };
/** Places that open with the words already written. The others open our page, and the words are pasted. */
const WRITE_IN: Partial<Record<Place, (text: string) => string>> = {
  whatsapp: (text) => `https://wa.me/?text=${encodeURIComponent(text)}`,
  x: (text) => `https://x.com/intent/post?text=${encodeURIComponent(text)}`,
  threads: (text) => `https://www.threads.com/intent/post?text=${encodeURIComponent(text)}`,
};
const say = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);
const SIZE = 1080;
const LARGEST_VIDEO = 60 * 1024 * 1024;
/** The longest video a free X page takes, in seconds. */
const LONGEST_ON_X = 140;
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
  // Pages Buffer can post to for us, and how each post went.
  const [auto, setAuto] = useState<AutoPage[]>([]);
  const [posting, setPosting] = useState(false);
  const [went, setWent] = useState<Partial<Record<Place, Went>>>({});
  const [mine, setMine] = useState({ heading: '', words: '', link: '' });
  const [photo, setPhoto] = useState<string | null>(null);
  const [picked, setPicked] = useState<File | null>(null);
  // A class video that is online can go out itself, in place of the picture.
  const [clip, setClip] = useState(false);
  const [seconds, setSeconds] = useState(0);
  // What Buffer kept from the last try, so a video is not sent up twice.
  const held = useRef<string | null>(null);
  const [note, setNote] = useState('');
  const post = choices?.find((one) => one.id === chosen)?.post;
  const text = changed[place] ?? post?.words[place] ?? '';
  const over = MOST[place] ? lettersIn(text, place) - MOST[place]! : 0;
  // WhatsApp, and each of our pages named in Settings.
  const places = PLACES.filter((one) => one === 'whatsapp' || pages.some((page) => page.place === one));
  const ownVideo = own && !!picked?.type.startsWith('video/');
  const videoFrom = item && clip ? clipPath(item) : ownVideo ? photo : null;
  const video = usePhoto && !!videoFrom;
  const photoFrom = videoFrom ? null : item ? `/api/showcase/post?item=${item}&photo=1` : photo;

  useEffect(() => { const dialog = box.current; dialog?.showModal(); return () => dialog?.close(); }, []);
  useEffect(() => {
    if (own) return;
    let here = true;
    ask(item ? `/api/showcase/post?item=${item}` : article ? `/api/showcase/post?article=${article}` : '/api/showcase/post?results=1').then((data) => {
      if (!here) return;
      const list: Choice[] = data.posts ?? [{ id: 'this', name: '', post: data.post }];
      setChoices(list); setHasPhoto(!!data.photo || !!data.video); setClip(!!data.video); setChosen(list[0]?.id ?? '');
    }).catch((error) => { if (here) setNote(problemOf(error)); });
    return () => { here = false; };
  }, [item, article, own]);
  // No answer only means the button to post to all is not shown; sharing one by one still works.
  useEffect(() => { let here = true; ask('/api/showcase/post-all').then((data) => { if (here) setAuto(data.pages); }).catch(() => undefined); return () => { here = false; }; }, []);
  useEffect(() => { setChanged({}); setOpened([]); setWent({}); held.current = null; }, [post, video]);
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
    // A video already on the website stays there: the post carries its link.
    const made = video && picked ? picked : await file();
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
        // Their own video is on their phone or computer already.
        const mineToAdd = video && picked;
        if (!mineToAdd) await save();
        const ready = mineToAdd ? 'Add your video.' : 'The picture is in your downloads, ready to add.';
        if (!written) await navigator.clipboard?.writeText(text).catch(() => undefined);
        if (written ?? page) window.open(written ?? page, '_blank', 'noopener');
        setNote(written ? `${NAMES[place]} is open with your words. ${ready}` : `Your ${NAMES[place]} page is open. The words are copied. Start a new post and paste them. ${ready}`);
      }
      setOpened((now) => (now.includes(place) ? now : [...now, place]));
    } catch (error) { if ((error as Error)?.name !== 'AbortError') setNote('It was not shared. Copy the words and save the picture instead.'); }
  };
  // A page that already has the post is left out, so nothing goes out twice.
  const left = auto.filter((page) => !went[page.place] || (went[page.place]!.state === 'failed'));
  const wordsAt = (where: Place) => changed[where] ?? post?.words[where] ?? '';
  const longOnes = left.filter(({ place: where }) => MOST[where] && lettersIn(wordsAt(where), where) > MOST[where]!);
  const postAll = async () => {
    const names = left.map((page) => `${NAMES[page.place]} (${page.name})`).join('\n');
    if (!window.confirm(`Post this now? Everyone will see it on:\n\n${names}\n\nPlease check the words and the ${video ? 'video' : 'picture'} first.`)) return;
    setPosting(true); setNote('');
    try {
      const form = new FormData();
      if (held.current) form.set('held', held.current);
      else if (video && item) form.set('item', item);
      else {
        const made = video && picked ? picked : await file();
        if (!made) throw new Error('The picture could not be made.');
        form.set('file', made);
      }
      form.set('words', JSON.stringify(Object.fromEntries(left.map((page) => [page.place, wordsAt(page.place)]))));
      const res = await fetch('/api/showcase/post-all', { method: 'POST', body: form });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) { held.current = null; throw new Error(json.error || 'It was not posted. Please try again.'); }
      const results = json.data.results as Outcome[];
      if (video) held.current = json.data.held;
      setWent((now) => ({ ...now, ...Object.fromEntries(results.map((one) => [one.place, one.id ? { state: 'going' } : { state: 'failed', problem: one.problem }])) }));
      setPosting(false);
      await Promise.all(results.filter((one) => one.id).map(async (one) => {
        for (let turn = 0; turn < 10; turn += 1) {
          await new Promise((done) => setTimeout(done, turn < 3 ? 3000 : 6000));
          const now = await ask(`/api/showcase/post-all?id=${one.id}`).catch(() => null) as Went | null;
          if (now && now.state !== 'going') { setWent((old) => ({ ...old, [one.place]: now })); return; }
        }
      }));
    } catch (error) {
      setNote((error as Error)?.message && !(error instanceof TypeError) ? (error as Error).message : 'We did not hear back. Look at your pages before you try again, so it is not posted twice.');
    } finally { setPosting(false); }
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
            <label className="block text-sm font-semibold">Photo or video (you can leave this empty)<input type="file" accept="image/*,video/mp4,video/quicktime,video/webm" onChange={(event) => {
              const file = event.target.files?.[0] ?? null;
              const big = !!file?.type.startsWith('video/') && file.size > LARGEST_VIDEO;
              setNote(big ? `This video is ${Math.round(file!.size / 1024 / 1024)} MB. The most is 60 MB. Choose a shorter one.` : '');
              if (big) event.target.value = '';
              setUsePhoto(false); setSeconds(0); setPicked(big ? null : file); setPhoto(file && !big ? URL.createObjectURL(file) : null);
            }} className={`${BOX} min-h-11`} /></label>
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
                <canvas ref={canvas} role="img" aria-label={`Picture for the post: ${post.line}`} className={`aspect-square w-full max-w-72 rounded-xl border border-border ${video ? 'hidden' : ''}`} />
                {video && <video src={videoFrom!} controls playsInline preload="metadata" aria-label="Video for the post" onLoadedMetadata={(event) => setSeconds(event.currentTarget.duration || 0)} className="max-h-96 w-full max-w-72 rounded-xl border border-border bg-black" />}
                {hasPhoto && <label className="mt-3 flex items-start gap-3 text-[15px]"><input type="checkbox" checked={usePhoto} disabled={posting} onChange={(event) => setUsePhoto(event.target.checked)} className="mt-0.5 h-5 w-5 shrink-0" /><span>Use the {videoFrom ? 'video' : 'photo'}. The parents of every child in it agreed to social media too.</span></label>}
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
            {auto.length > 0 && (
              <div className="space-y-2 rounded-xl border border-primary/30 bg-primary/5 p-4">
                {left.length > 0 && <button type="button" disabled={posting || longOnes.length > 0} onClick={() => void postAll()} className="min-h-11 rounded-xl bg-primary px-6 text-sm font-semibold text-primary-foreground disabled:opacity-50">{posting ? (video && !held.current ? 'Sending the video… keep this page open' : 'Posting…') : `Post to ${say(left.map((page) => NAMES[page.place]))} now`}</button>}
                {longOnes.length > 0 && <p className="text-[15px]">Too long for {say(longOnes.map((page) => NAMES[page.place]))}. Choose it above and make the words shorter.</p>}
                {video && seconds > LONGEST_ON_X && left.some((page) => page.place === 'x') && <p className="text-[15px]">This video is longer than 2 minutes 20 seconds, so X may refuse it. The others can still go out.</p>}
                {Object.keys(went).length > 0 && (
                  <ul role="status" className="space-y-1 text-[15px]">
                    {auto.filter((page) => went[page.place]).map((page) => { const how = went[page.place]!; return (
                      <li key={page.place} className="break-words"><span className="font-semibold">{NAMES[page.place]}:</span> {how.state === 'posted' ? <>posted. {how.link && <a href={how.link} target="_blank" rel="noopener" className="font-semibold text-primary underline">See it</a>}</> : how.state === 'going' ? 'on its way.' : `not posted. ${how.problem ?? ''}`}</li>
                    ); })}
                  </ul>
                )}
              </div>
            )}
            <div className="flex flex-wrap gap-3">
              <button type="button" disabled={over > 0} onClick={() => void share()} className={auto.length ? PLAIN : 'min-h-11 rounded-xl bg-primary px-6 text-sm font-semibold text-primary-foreground disabled:opacity-50'}>Share on {NAMES[place]}</button>
              <button type="button" onClick={() => void copy()} className={PLAIN}>Copy the words</button>
              {!(video && picked) && <button type="button" onClick={() => void save()} className={PLAIN}>Save the picture</button>}
              {item && clip && <a href={clipPath(item)} target="_blank" rel="noopener" className={PLAIN}>Open the video</a>}
              {own && <button type="button" onClick={() => { setChoices(null); setNote(''); }} className={PLAIN}>Change what it says</button>}
            </div>
            <p className="text-sm text-muted-foreground">{own ? 'Nothing is posted until you press the button yourself. Please do not name a child.' : 'Nothing is posted until you press the button yourself. No learner is named.'}</p>
          </>
        )}
      </div>
    </dialog>
  );
}
