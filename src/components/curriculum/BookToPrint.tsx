'use client';

import { useState } from 'react';
import { printHtml } from '@/lib/print/print-document';

type Way = { html: string; pages: number; sheets: number };
const chip = (on: boolean) => `inline-flex min-h-11 touch-manipulation items-center justify-center rounded-xl border px-4 text-[15px] font-semibold ${on ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-foreground'}`;

/** A parent prints the book: at home, or as a file for a print shop. */
export function BookToPrint({ course, className, school, ways }: { course: string; className: string; school: string; ways: Record<'both' | 'one', Way> }) {
  const [sides, setSides] = useState<'both' | 'one'>('both');
  const way = ways[sides];
  return (
    <main className="min-h-dvh bg-background px-4 py-8 text-foreground">
      <div className="mx-auto max-w-lg space-y-7">
        <header>
          <p className="text-sm text-muted-foreground">{[school, className].filter(Boolean).join(' · ')}</p>
          <h1 className="break-words text-3xl font-bold">{course} activity book</h1>
          <p className="mt-2 text-[15px]">Print this book for your child. They write in it during lessons and at home.</p>
        </header>
        <section className="space-y-3">
          <h2 className="text-lg font-bold">How will you print it?</h2>
          <div className="flex flex-wrap gap-2">{([['both', 'Both sides of the paper'], ['one', 'One side only']] as const).map(([key, label]) => <button key={key} type="button" aria-pressed={sides === key} onClick={() => setSides(key)} className={chip(sides === key)}>{label}</button>)}</div>
          <p className="text-[15px]">{way.pages} pages on {way.sheets} sheets of A4 paper. Black ink only.</p>
          <button type="button" onClick={() => printHtml(way.html)} className={`${chip(true)} w-full`}>Print or save the book</button>
          <p className="text-sm text-muted-foreground">Nothing happens? Open this page in Chrome or Safari, then press the button again.</p>
        </section>
        <section>
          <h2 className="text-lg font-bold">Printing at home</h2>
          <ol className="mt-2 list-decimal space-y-1 pl-6 text-[15px]">
            <li>Press the button and choose your printer.</li>
            <li>Choose A4 and black and white.</li>
            {sides === 'both' && <li>Choose “print on both sides”, then “flip on long edge”.</li>}
            <li>Staple it on the left side.</li>
          </ol>
        </section>
        <section>
          <h2 className="text-lg font-bold">Using a print shop</h2>
          <ol className="mt-2 list-decimal space-y-1 pl-6 text-[15px]">
            <li>Press the button and choose “Save as PDF”.</li>
            <li>Send that file to the print shop on WhatsApp.</li>
            <li>Tell them: “A4, black and white, {sides === 'both' ? 'both sides' : 'one side'}, actual size, bind on the left.”</li>
          </ol>
        </section>
        <section>
          <h2 className="mb-2 text-lg font-bold">What it looks like</h2>
          <iframe title="The book" sandbox="" srcDoc={way.html.replace('</head>', '<style>body{zoom:.4;background:#d4d4d4!important}.page{margin:0 auto 14px}</style></head>')} className="h-[30rem] w-full rounded-xl border border-border bg-white" />
        </section>
      </div>
    </main>
  );
}
