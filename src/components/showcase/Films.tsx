'use client';

import { useEffect, useRef, useState } from 'react';

/** Plays a YouTube film over the page. Closing it stops the sound. */
export function FilmPlayer({ film, onClose }: { film: string | null; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (film && !box.current?.open) box.current?.showModal(); }, [film]);
  return (
    <dialog ref={box} aria-label="Film" onClose={onClose} className="m-auto w-[min(64rem,96vw)] rounded-xl bg-black p-0 backdrop:bg-black/80">
      {film && <iframe title="Film" src={`https://www.youtube-nocookie.com/embed/${film}?autoplay=1&rel=0`} allow="autoplay; encrypted-media; fullscreen; picture-in-picture" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" className="aspect-video w-full border-0" />}
      <div className="flex justify-end p-2"><button type="button" onClick={() => box.current?.close()} className="inline-flex min-h-11 items-center rounded-lg px-4 text-sm font-semibold text-white">Close</button></div>
    </dialog>
  );
}

export type Film = { id: string; title: string; about: string; film: string; school: string };

/** The films as a wall of pictures. Press one to watch. */
export function FilmWall({ films }: { films: Film[] }) {
  const [playing, setPlaying] = useState<string | null>(null);
  return (
    <>
      <ul className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {films.map((one) => (
          <li key={one.id}>
            <button type="button" onClick={() => setPlaying(one.film)} aria-label={`Watch ${one.title}`} className="flex h-full w-full flex-col overflow-hidden rounded-2xl border border-border bg-card text-left hover:border-primary">
              <span className="relative block aspect-video w-full bg-black">
                {/* eslint-disable-next-line @next/next/no-img-element -- the picture belongs to YouTube */}
                <img src={`https://i.ytimg.com/vi/${one.film}/hqdefault.jpg`} alt="" loading="lazy" className="h-full w-full object-cover" />
                <span aria-hidden="true" className="absolute inset-0 m-auto flex h-14 w-14 items-center justify-center rounded-full bg-black/70"><svg viewBox="0 0 24 24" className="ml-1 h-7 w-7 fill-white"><path d="M7 4l13 8-13 8z" /></svg></span>
              </span>
              <span className="block p-5">
                <span className="block break-words text-lg font-bold text-foreground">{one.title}</span>
                {one.about && <span className="mt-1 block break-words text-[15px] text-foreground">{one.about}</span>}
                {one.school && <span className="mt-2 block text-sm text-muted-foreground">{one.school}</span>}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <FilmPlayer film={playing} onClose={() => setPlaying(null)} />
    </>
  );
}
