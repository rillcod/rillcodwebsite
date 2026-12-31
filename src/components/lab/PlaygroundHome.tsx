'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { Bot, Braces, CodeXml, Globe, Puzzle, type LucideIcon } from 'lucide-react';
import { LAB_EXAMPLES, LEVELS } from '@/data/lab-examples';
import { byTerm, languageName, PLAY_LANGUAGES, whereWeAre, type LessonCode, type PlayLanguage, type Term } from '@/lib/lab/work';

export type Saved = { id: string; title: string; language: string; code: string; blocks_xml: string | null; created_at: string; updated_at: string; lesson_id: string | null; assignment_id: string | null };
export type FromLesson = { lessonId: string; title: string; week: number | null; pieces: LessonCode[] };
export type Waiting = { id: string; title: string; due: string | null };

const ICONS: Record<PlayLanguage, LucideIcon> = { scratch: Puzzle, python: CodeXml, html: Globe, javascript: Braces, robotics: Bot };
const TINT: Record<PlayLanguage, string> = {
  scratch: 'bg-amber-400/25 text-amber-900 dark:text-amber-200', python: 'bg-blue-500/15 text-blue-800 dark:text-blue-200', html: 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-200',
  javascript: 'bg-yellow-400/25 text-yellow-900 dark:text-yellow-200', robotics: 'bg-cyan-500/15 text-cyan-900 dark:text-cyan-200',
};
export function LanguageMark({ id, big = false }: { id: string; big?: boolean }) {
  const Icon = ICONS[id as PlayLanguage] ?? CodeXml;
  return <span aria-hidden className={`grid shrink-0 place-items-center rounded-xl ${big ? 'h-12 w-12' : 'h-10 w-10'} ${TINT[id as PlayLanguage] ?? 'bg-muted'}`}><Icon className={big ? 'h-6 w-6' : 'h-5 w-5'} /></span>;
}
const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Africa/Lagos' });
const SHAPE = 'flex w-full min-h-16 items-center gap-3 rounded-2xl border p-3 text-left transition-colors';
const ROW = `${SHAPE} border-border bg-card hover:border-primary`;

/** Where making begins: this week's lesson, something new, and everything made before, term by term. */
export function PlaygroundHome({ today, terms, lessons, waiting, mine, staff, pick, onPick, onOpen, onNew, problem, onRetry }: {
  today: string; terms: Term[]; lessons: FromLesson[]; waiting: Waiting[]; mine: Saved[] | null; staff: boolean;
  pick: PlayLanguage; onPick: (id: PlayLanguage) => void;
  onOpen: (work: Saved) => void; onNew: (start: { language: PlayLanguage; code?: string; title?: string; lessonId?: string; idea?: string }) => void;
  problem: boolean; onRetry: () => void;
}) {
  const now = useMemo(() => whereWeAre(today, terms), [today, terms]);
  const groups = useMemo(() => byTerm(mine ?? [], terms), [mine, terms]);
  const [find, setFind] = useState('');
  const words = find.trim().toLowerCase();
  const last = mine?.length ? [...mine].sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0] : null;
  const chosen = PLAY_LANGUAGES.find((one) => one.id === pick)!;
  const lessonsWithCode = lessons.filter((lesson) => lesson.pieces.length);
  const list = (rows: Saved[]) => (
    <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
      {rows.map((work) => (
        <li key={work.id}><button type="button" onClick={() => onOpen(work)} className={ROW}><LanguageMark id={work.language} /><span className="min-w-0"><span className="block truncate font-bold">{work.title}</span><span className="block text-sm text-muted-foreground">{languageName(work.language)}, {day(work.updated_at)}</span></span></button></li>
      ))}
    </ul>
  );
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-5xl space-y-8 px-4 py-5 pb-28 sm:px-6 sm:py-8 md:pb-16">
        <header className="space-y-1">
          <Link href={staff ? '/dashboard' : '/dashboard/learning'} className="inline-flex min-h-11 items-center text-sm font-semibold text-primary md:hidden">Back</Link>
          <h1 className="text-2xl font-bold sm:text-3xl">Playground</h1>
          {now.says && <p className="text-muted-foreground">{now.says}</p>}
        </header>
        {problem && <p role="alert" className="rounded-2xl border border-amber-500/60 bg-amber-500/10 px-4 py-2 text-sm">Some of your work did not open. <button type="button" onClick={onRetry} className="min-h-11 font-bold text-primary">Try again</button></p>}

        {last && (
          <button type="button" onClick={() => onOpen(last)} className="flex w-full items-center gap-4 rounded-2xl border-2 border-primary bg-primary/5 p-4 text-left hover:bg-primary/10">
            <LanguageMark id={last.language} big />
            <span className="min-w-0 flex-1"><span className="block text-sm text-muted-foreground">Carry on where you stopped</span><span className="block break-words text-lg font-bold">{last.title}</span></span>
            <span className="hidden min-h-11 items-center rounded-xl bg-primary px-5 text-sm font-bold text-primary-foreground sm:inline-flex">Open</span>
          </button>
        )}

        {waiting.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-lg font-bold">Home practice waiting</h2>
            <ul className="grid gap-2 sm:grid-cols-2">{waiting.map((task) => <li key={task.id}><Link href={`/dashboard/playground?assignmentId=${task.id}`} className={`${SHAPE} border-amber-500/60 bg-amber-500/10 hover:border-amber-600`}><span className="min-w-0"><span className="block break-words font-bold">{task.title}</span>{task.due && <span className="block text-sm">Hand it in by {day(task.due)}</span>}</span></Link></li>)}</ul>
          </section>
        )}

        {lessonsWithCode.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-lg font-bold">From this week’s lesson</h2>
            {lessonsWithCode.map((lesson) => (
              <div key={lesson.lessonId} className="space-y-2">
                <p className="text-sm text-muted-foreground">{lesson.week ? `Week ${lesson.week}: ` : ''}{lesson.title}</p>
                <ul className="grid gap-2 sm:grid-cols-2">
                  {lesson.pieces.map((piece, i) => (
                    <li key={i}><button type="button" onClick={() => onNew({ language: piece.language, code: piece.code, title: lesson.title, lessonId: lesson.lessonId })} className={ROW}><LanguageMark id={piece.language} /><span className="min-w-0"><span className="block font-bold">Try the {languageName(piece.language)}{lesson.pieces.length > 1 ? `, part ${i + 1}` : ''}</span><span className="block truncate font-mono text-xs text-muted-foreground">{piece.code.split('\n').find((line) => line.trim() && !line.trim().startsWith('#') && !line.trim().startsWith('<!'))?.trim()}</span></span></button></li>
                  ))}
                </ul>
              </div>
            ))}
          </section>
        )}

        <section className="space-y-3">
          <h2 className="text-lg font-bold">Make something new</h2>
          <div role="group" aria-label="What do you want to use?" className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
            {PLAY_LANGUAGES.map((one) => (
              <button key={one.id} type="button" aria-pressed={pick === one.id} onClick={() => onPick(one.id)} className={`flex min-h-14 items-center gap-2.5 rounded-2xl border-2 p-2.5 text-left text-sm font-bold ${pick === one.id ? 'border-primary bg-primary/10' : 'border-border bg-card hover:border-primary/50'}`}><LanguageMark id={one.id} />{one.name}</button>
            ))}
          </div>
          <p className="text-sm text-muted-foreground">{chosen.about}.</p>
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            <li><button type="button" onClick={() => onNew({ language: pick })} className={`${SHAPE} border-dashed border-primary/60 bg-card font-bold text-primary hover:border-primary`}>Start with an empty page</button></li>
          </ul>
          {([1, 2, 3] as const).map((level) => {
            const ideas = (LAB_EXAMPLES[pick] ?? []).filter((idea) => idea.level === level);
            return ideas.length > 0 && (
              <div key={level} className="space-y-2">
                <h3 className="text-sm font-bold">{LEVELS[level]}</h3>
                <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{ideas.map((idea) => <li key={idea.name}><button type="button" onClick={() => onNew({ language: pick, code: idea.code, title: idea.name, idea: idea.name })} className={ROW}><span className="min-w-0"><span className="block font-bold">{idea.name}</span><span className="block text-sm text-muted-foreground">{idea.desc}. {idea.steps.length} steps.</span></span></button></li>)}</ul>
              </div>
            );
          })}
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-bold">My work</h2>
          {mine === null && !problem && <p role="status" className="text-muted-foreground">Finding your work…</p>}
          {mine?.length === 0 && <p className="text-muted-foreground">Nothing yet. What you make is saved here by itself.</p>}
          {(mine?.length ?? 0) > 9 && <input type="search" value={find} onChange={(event) => setFind(event.target.value)} aria-label="Find my work" placeholder="Find my work" className="min-h-11 w-full rounded-xl border border-border bg-background px-4 text-base outline-none focus:border-primary sm:max-w-sm" />}
          {words ? (() => { const found = (mine ?? []).filter((work) => `${work.title} ${languageName(work.language)}`.toLowerCase().includes(words)); return found.length ? list(found) : <p className="text-muted-foreground">Nothing has that name.</p>; })()
            : groups.map((group, i) => (
              <details key={group.key} open={i === 0} className="group">
                <summary className="flex min-h-11 cursor-pointer items-center gap-2 font-semibold">{group.name}<span className="text-sm font-normal text-muted-foreground">{group.rows.length} {group.rows.length === 1 ? 'piece' : 'pieces'} of work</span></summary>
                <div className="pt-1">{list(group.rows)}</div>
              </details>
            ))}
          {staff && <Link href="/dashboard/projects" className="inline-flex min-h-11 items-center font-semibold text-primary">See what your learners made</Link>}
        </section>
      </div>
    </div>
  );
}
