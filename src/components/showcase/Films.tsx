'use client';

import { useEffect, useRef, useState } from 'react';

/** A photo or video kept by us, not on YouTube. */
export type Clip = { kind: 'image' | 'video'; src: string };
export type Showing = { film?: string | null; clip?: Clip | null };

/** Shows a YouTube film, or a video or photo of a class, over the page. Closing it stops the sound. */
export function FilmPlayer({ film, clip, onClose }: Showing & { onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  const open = film ?? clip?.src;
  useEffect(() => { if (open && !box.current?.open) box.current?.showModal(); }, [open]);
  return (
    <dialog ref={box} aria-label={clip?.kind === 'image' ? 'Photo' : 'Film'} onClose={onClose} className="m-auto w-[min(64rem,96vw)] rounded-xl bg-black p-0 backdrop:bg-black/80">
      {film && <iframe title="Film" src={`https://www.youtube-nocookie.com/embed/${film}?autoplay=1&rel=0`} allow="autoplay; encrypted-media; fullscreen; picture-in-picture" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" className="aspect-video w-full border-0" />}
      {!film && clip?.kind === 'video' && <video src={clip.src} controls autoPlay playsInline className="max-h-[80dvh] w-full" />}
      {/* eslint-disable-next-line @next/next/no-img-element -- the address changes each time it is asked for */}
      {!film && clip?.kind === 'image' && <img src={clip.src} alt="" className="max-h-[80dvh] w-full object-contain" />}
      <div className="flex justify-end p-2"><button type="button" onClick={() => box.current?.close()} className="inline-flex min-h-11 items-center rounded-lg px-4 text-sm font-semibold text-white">Close</button></div>
    </dialog>
  );
}

export type Film = Showing & { id: string; title: string; about: string; school: string };

/** The films and class moments as a wall of pictures. Press one to see it. */
export function FilmWall({ films }: { films: Film[] }) {
  const [playing, setPlaying] = useState<Film | null>(null);
  return (
    <>
      <ul className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {films.map((one) => {
          const photo = one.clip?.kind === 'image';
          return (
            <li key={one.id}>
              <button type="button" onClick={() => setPlaying(one)} aria-label={`${photo ? 'See' : 'Watch'} ${one.title}`} className="flex h-full w-full flex-col overflow-hidden rounded-2xl border border-border bg-card text-left hover:border-primary">
                <span className="relative block aspect-video w-full bg-black">
                  {one.clip?.kind === 'video'
                    ? <video src={`${one.clip.src}#t=0.5`} preload="metadata" muted playsInline tabIndex={-1} className="pointer-events-none h-full w-full object-cover" />
                    // eslint-disable-next-line @next/next/no-img-element -- the picture belongs to YouTube or changes its address
                    : <img src={one.clip?.src ?? `https://i.ytimg.com/vi/${one.film}/hqdefault.jpg`} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />}
                  {!photo && <span aria-hidden="true" className="absolute inset-0 m-auto flex h-14 w-14 items-center justify-center rounded-full bg-black/70"><svg viewBox="0 0 24 24" className="ml-1 h-7 w-7 fill-white"><path d="M7 4l13 8-13 8z" /></svg></span>}
                </span>
                <span className="block p-5">
                  <span className="block break-words text-lg font-bold text-foreground">{one.title}</span>
                  {one.about && <span className="mt-1 block break-words text-[15px] text-foreground">{one.about}</span>}
                  {one.school && <span className="mt-2 block text-sm text-muted-foreground">{one.school}</span>}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <FilmPlayer film={playing?.film} clip={playing?.clip} onClose={() => setPlaying(null)} />
    </>
  );
}
