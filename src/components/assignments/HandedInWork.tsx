'use client';

import { useState } from 'react';
import { CheckCircleIcon, XCircleIcon } from '@/lib/icons';
import AIMarkdown from '@/components/ai/AIMarkdown';
import { SubmissionAttachmentCard, isSubmissionImageUrl } from '@/components/submissions/SubmissionAttachmentCard';
import UniversalFilePreviewModal from '@/components/submissions/UniversalFilePreviewModal';
import { answersOf, extrasOf, filesOf } from '@/lib/assignments/hand-in';

const HEADING = 'text-sm font-bold text-foreground';
const looksLikeCode = (text: string) => /(^|\n)\s*(def |import |from \w+ import|function |const |let |#include|<html|<!doctype|class \w+[:({])/i.test(text);

function Photo({ url, label, caption, alone, onOpen }: { url: string; label: string; caption?: string; alone: boolean; onOpen: () => void }) {
  const [lost, setLost] = useState(false);
  if (lost) return <SubmissionAttachmentCard url={url} name={label} compact preview={false} />;
  return (
    <figure className="overflow-hidden rounded-xl border border-border bg-background">
      <button type="button" onClick={onOpen} aria-label={`Open ${label}`} className="block w-full cursor-zoom-in">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={url} alt={caption || label} onError={() => setLost(true)} className={alone ? 'mx-auto max-h-[70dvh] w-full bg-muted object-contain' : 'aspect-[4/3] w-full bg-muted object-cover'} />
      </button>
      {caption && <figcaption className="border-t border-border px-3 py-2 text-sm text-foreground">{caption}</figcaption>}
    </figure>
  );
}

/** Everything a learner handed in, shown the same way to the learner, the parent, the school and the teacher. */
export function HandedInWork({ work, questions, checked, learner }: {
  work: any;
  questions?: any[] | null;
  /** From the answer key. Teachers only. */
  checked?: Array<'correct' | 'wrong' | 'skipped' | 'manual'> | null;
  learner?: string | null;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const files = filesOf(work);
  const photos = files.filter((file) => file.type?.startsWith('image/') || isSubmissionImageUrl(file.url));
  const others = files.filter((file) => !photos.includes(file));
  const answers = answersOf(work?.answers);
  const { links, code, explanation } = extrasOf(work);
  const text = String(work?.submission_text ?? '').trim() || explanation;
  const asked = Array.isArray(questions) ? questions : [];
  const answered = asked.filter((_, i) => (answers[i] ?? '').trim()).length;
  const showAnswers = asked.length > 0 && (answered > 0 || (!files.length && !text && !code));

  if (!files.length && !text && !code && !links.length && !answered) {
    return <p className="rounded-xl border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">Nothing was sent here. It may have been done on paper.</p>;
  }

  return (
    <div className="space-y-5">
      {photos.length > 0 && (
        <div className={photos.length === 1 ? '' : 'grid grid-cols-2 items-start gap-3'}>
          {photos.map((file, i) => <Photo key={file.url} url={file.url} label={photos.length === 1 ? 'photo' : `photo ${i + 1}`} caption={file.caption} alone={photos.length === 1} onOpen={() => setOpen(file.url)} />)}
        </div>
      )}
      {others.length > 0 && <div className="space-y-2">{others.map((file) => <SubmissionAttachmentCard key={file.url} compact url={file.url} name={file.name} integrityStatus={file.integrity_status} />)}</div>}
      {links.length > 0 && (
        <ul className="space-y-1">{links.map((link) => <li key={link}><a href={link} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center break-all text-sm font-semibold text-primary hover:underline">{link}</a></li>)}</ul>
      )}
      {showAnswers && (
        <section className="space-y-2">
          <h3 className={HEADING}>{answered} of {asked.length} {asked.length === 1 ? 'question' : 'questions'} answered</h3>
          <ol className="divide-y divide-border rounded-xl border border-border">
            {asked.map((question, i) => {
              const answer = (answers[i] ?? '').trim();
              const result = checked?.[i];
              return (
                <li key={i} className="space-y-1 px-4 py-3 text-sm">
                  <p className="whitespace-pre-wrap text-muted-foreground">{i + 1}. {question.question_text}</p>
                  <p className={`whitespace-pre-wrap break-words ${answer ? 'text-base font-semibold text-foreground' : 'text-muted-foreground'}`}>{answer || 'Not answered'}</p>
                  {result === 'correct' && <p className="flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-400"><CheckCircleIcon className="h-4 w-4" /> Right</p>}
                  {result === 'wrong' && <p className="flex items-center gap-1.5 font-semibold text-rose-700 dark:text-rose-400"><XCircleIcon className="h-4 w-4 shrink-0" /> Wrong. The answer is {question.correct_answer}</p>}
                  {result === 'manual' && answer && <p className="font-semibold text-foreground">You mark this one{question.points != null ? ` (${question.points} ${Number(question.points) === 1 ? 'mark' : 'marks'})` : ''}</p>}
                </li>
              );
            })}
          </ol>
        </section>
      )}
      {code && (
        <section className="space-y-2">
          <h3 className={HEADING}>Code</h3>
          <pre className="max-h-[32rem] overflow-auto rounded-xl border border-border bg-muted/40 p-4 text-sm text-foreground"><code>{code}</code></pre>
        </section>
      )}
      {text && (
        text.includes('```')
          ? <AIMarkdown content={text} className="text-base text-foreground" />
          : looksLikeCode(text)
            ? <pre className="max-h-[32rem] overflow-auto rounded-xl border border-border bg-muted/40 p-4 text-sm text-foreground"><code>{text}</code></pre>
            : <p className="whitespace-pre-wrap break-words text-base leading-relaxed text-foreground">{text}</p>
      )}
      {open && <UniversalFilePreviewModal url={open} studentName={learner} onClose={() => setOpen(null)} />}
    </div>
  );
}
