'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowPathIcon, CameraIcon, ExclamationTriangleIcon, PhotoIcon, PlusIcon, XMarkIcon } from '@/lib/icons';
import IntegratedCodeRunner from '@/components/studio/IntegratedCodeRunner';
import BlockSequencer from '@/components/assignments/BlockSequencer';
import { SubmissionAttachmentCard, isSubmissionImageUrl } from '@/components/submissions/SubmissionAttachmentCard';
import { MOBILE_STICKY_ACTIONS_BOTTOM } from '@/components/mobile/mobile-styles';
import { compressStudentImage } from '@/lib/files/compress-student-image';
import { MAX_HAND_IN_FILES, answersOf, attachmentFromUpload, filesOf, handInState, type SubmissionAttachment } from '@/lib/assignments/hand-in';

const MAX_BYTES = 10 * 1024 * 1024;
const FIELD = 'w-full rounded-xl border border-border bg-background px-4 py-3 text-base text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20';
const HEADING = 'text-base font-bold text-foreground';

type Draft = { text: string; code: string; output: string; answers: Record<number, string>; files: SubmissionAttachment[] };

const EMPTY: Draft = { text: '', code: '', output: '', answers: {}, files: [] };

function readWork(work: any, coding: boolean): Draft {
  if (!work) return EMPTY;
  const written = String(work.submission_text ?? '');
  const parts = coding ? written.match(/^```\n([\s\S]*?)\n```\n\n(?:Output:\n([\s\S]*?)\n\n)?([\s\S]*)$/) : null;
  return {
    text: parts ? parts[3] ?? '' : written,
    code: parts?.[1] ?? '',
    output: parts?.[2] ?? '',
    answers: answersOf(work.answers),
    files: filesOf(work),
  };
}

function removeUpload(url: string) {
  void fetch('/api/files/upload', {
    method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url }),
  }).catch(() => {});
}

function CodingBlocks({ question, value, onChange }: { question: any; value: string; onChange: (value: string) => void }) {
  const parts: string[] = (question.metadata?.logic_sentence || 'Logic: [BLANK]').split('[BLANK]');
  const blocks: string[] = question.metadata?.logic_blocks || [];
  const gaps = parts.length - 1;
  const filled = Array.from({ length: gaps }, (_, i) => (value ? value.split(',')[i]?.trim() ?? '' : ''));
  const put = (block: string) => {
    if (!gaps) return;
    const next = [...filled];
    const empty = next.findIndex((item) => !item);
    next[empty === -1 ? 0 : empty] = block;
    onChange(next.join(', '));
  };
  return (
    <div className="space-y-3">
      <p className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-background p-4 text-base leading-loose text-foreground">
        {parts.map((part, i) => (
          <span key={i} className="contents">
            <span>{part}</span>
            {i < gaps && <span className="inline-flex min-h-9 min-w-20 items-center justify-center rounded-lg border-2 border-dashed border-primary/40 px-3 font-bold text-primary">{filled[i] || '?'}</span>}
          </span>
        ))}
      </p>
      <div className="flex flex-wrap gap-2">
        {blocks.map((block, i) => (
          <button key={i} type="button" onClick={() => put(block)} className="min-h-11 rounded-xl border border-border bg-card px-4 text-sm font-semibold text-foreground hover:border-primary/50">{block}</button>
        ))}
        {value && <button type="button" onClick={() => onChange('')} className="min-h-11 px-3 text-sm font-semibold text-primary">Start again</button>}
      </div>
    </div>
  );
}

/** Where a learner answers, photographs and hands in one piece of work. */
export function HandInForm({ assignment, submission, learnerId, onDone, onCancel, onPreview }: {
  assignment: any;
  /** Work already handed in, when the learner is changing it. */
  submission: any | null;
  learnerId: string;
  onDone: (saved: any, note?: string) => void;
  onCancel?: () => void;
  onPreview: (url: string) => void;
}) {
  const coding = assignment.assignment_type === 'coding';
  const inSteps = !!assignment.metadata?.multi_step;
  const questions: any[] = Array.isArray(assignment.questions) ? assignment.questions : [];
  const [work, setWork] = useState<Draft>(() => readWork(submission, coding));
  const handedIn = useMemo(() => new Set(filesOf(submission).map((file) => file.url)), [submission]);
  const [draftReady, setDraftReady] = useState(false);
  const [restored, setRestored] = useState(false);
  const [draftProblem, setDraftProblem] = useState<string | null>(null);
  const [adding, setAdding] = useState(0);
  const [failed, setFailed] = useState<Array<{ file: File; why: string }>>([]);
  const [fileNote, setFileNote] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const draftKey = submission ? null : `rillcod-assignment-draft:${learnerId}:${assignment.id}`;
  const change = (part: Partial<Draft>) => setWork((current) => ({ ...current, ...part }));

  // Unfinished work comes back after a refresh or a lost connection. Only uploaded links are kept, never the photos themselves.
  useEffect(() => {
    if (!draftKey) return;
    try {
      const raw = localStorage.getItem(draftKey);
      const draft = raw ? JSON.parse(raw) : null;
      if (draft && typeof draft === 'object') {
        const kept: Draft = {
          text: typeof draft.text === 'string' ? draft.text : '',
          code: typeof draft.codeAnswer === 'string' ? draft.codeAnswer : '',
          output: typeof draft.codeOutput === 'string' ? draft.codeOutput : '',
          answers: answersOf(draft.answers),
          files: filesOf({ attachments: draft.attachments, answers: { snapshots: draft.snapshots } }),
        };
        if (kept.text || kept.code || kept.files.length || Object.values(kept.answers).some(Boolean)) {
          setWork(kept);
          setRestored(true);
        }
      }
    } catch (error) {
      console.warn('[assignment-draft] saved work could not be restored', error);
      setDraftProblem('Could not reopen your draft. Your submitted work is safe.');
    }
    setDraftReady(true);
  }, [draftKey]);

  useEffect(() => {
    if (!draftReady || !draftKey) return;
    const timer = window.setTimeout(() => {
      try {
        localStorage.setItem(draftKey, JSON.stringify({
          text: work.text, codeAnswer: work.code, codeOutput: work.output, answers: work.answers, attachments: work.files, savedAt: new Date().toISOString(),
        }));
      } catch (error) {
        console.warn('[assignment-draft] work could not be saved locally', error);
        setDraftProblem('Your draft is not saving. Keep this page open until you submit.');
      }
    }, 400);
    return () => window.clearTimeout(timer);
  }, [draftKey, draftReady, work]);

  async function upload(file: File): Promise<SubmissionAttachment> {
    // A phone photo is made small first, so its first size never matters.
    const ready = await compressStudentImage(file, { maxDimension: 1600, targetBytes: 260 * 1024 });
    if (ready.size > MAX_BYTES) throw new Error('it is bigger than 10 MB');
    const form = new FormData();
    form.append('file', ready);
    const res = await fetch('/api/files/upload', { method: 'POST', body: form });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(typeof json.error === 'string' ? json.error : 'it did not go through');
    return attachmentFromUpload(json, file.name);
  }

  async function addFiles(chosen: FileList | File[] | null) {
    const wanted = Array.from(chosen ?? []);
    if (!wanted.length) return;
    const room = MAX_HAND_IN_FILES - work.files.length - adding;
    const files = wanted.slice(0, Math.max(0, room));
    setFileNote(files.length < wanted.length ? `You can add up to ${MAX_HAND_IN_FILES} files. The rest were left out.` : null);
    if (!files.length) return;
    setFailed((current) => current.filter((item) => !files.includes(item.file)));
    setAdding((count) => count + files.length);
    const results = await Promise.allSettled(files.map(upload));
    const added: SubmissionAttachment[] = [];
    const lost: Array<{ file: File; why: string }> = [];
    results.forEach((result, i) => {
      if (result.status === 'fulfilled') added.push(result.value);
      else lost.push({ file: files[i], why: result.reason instanceof TypeError ? 'check your internet' : result.reason?.message ?? 'it did not go through' });
    });
    setWork((current) => ({ ...current, files: [...current.files, ...added] }));
    setFailed((current) => [...current, ...lost]);
    setAdding((count) => count - files.length);
  }

  function removeFile(url: string) {
    change({ files: work.files.filter((file) => file.url !== url) });
    // A file already handed in stays stored until the change itself is handed in.
    if (!handedIn.has(url)) removeUpload(url);
  }

  async function handIn(event: React.FormEvent) {
    event.preventDefault();
    if (saving || adding || !state.ready) return;
    setSaving(true);
    setProblem(null);
    const typed = coding && work.code.trim()
      ? `\`\`\`\n${work.code}\n\`\`\`\n\n${work.output ? `Output:\n${work.output}\n\n` : ''}${work.text}`
      : work.text;
    try {
      const res = await fetch(`/api/assignments/${assignment.id}/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          portal_user_id: learnerId,
          submission_text: typed,
          answers: submission?.answers || Object.keys(work.answers).length ? work.answers : null,
          file_url: work.files[0]?.url ?? null,
          attachments: work.files,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Your work was not sent. Please try again.');
      let note: string | undefined;
      if (draftKey) {
        try { localStorage.removeItem(draftKey); } catch (error) {
          console.warn('[assignment-draft] completed draft could not be cleared', error);
          note = 'Work submitted. An older draft may still appear on this device.';
        }
      }
      onDone(json.data, note);
    } catch (error) {
      setProblem(error instanceof TypeError ? 'Your work was not sent. Check your internet and try again. Nothing is lost.' : (error as Error).message);
      setSaving(false);
    }
  }

  const state = handInState({
    questions: questions.length,
    answered: questions.filter((_, i) => (work.answers[i] ?? '') !== '').length,
    files: work.files.length, text: work.text, code: work.code,
  });
  const answer = (i: number, value: string) => setWork((current) => ({ ...current, answers: { ...current.answers, [i]: value } }));
  const photos = work.files.filter((file) => file.type?.startsWith('image/') || isSubmissionImageUrl(file.url));
  const others = work.files.filter((file) => !photos.includes(file));

  return (
    <form onSubmit={handIn} className={`space-y-7 ${MOBILE_STICKY_ACTIONS_BOTTOM} sm:pb-0`}>
      {submission && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-muted/40 px-4 py-2">
          <p className="text-sm text-foreground">Change your work, then send it again.</p>
          {onCancel && <button type="button" onClick={onCancel} className="min-h-11 shrink-0 px-2 text-sm font-semibold text-primary">Cancel</button>}
        </div>
      )}
      {restored && <p role="status" className="rounded-xl border border-border bg-muted/40 px-4 py-3 text-sm text-foreground">We kept the work you had not finished.</p>}
      {draftProblem && (
        <div role="status" className="flex items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 pl-4 text-sm text-foreground">
          <span className="py-3">{draftProblem}</span>
          <button type="button" onClick={() => setDraftProblem(null)} aria-label="Dismiss draft warning" className="flex h-11 w-11 shrink-0 items-center justify-center"><XMarkIcon className="h-5 w-5" /></button>
        </div>
      )}

      {questions.map((q, i) => (
        <fieldset key={i} className="space-y-3 border-b border-border pb-7">
          <legend className="float-left w-full whitespace-pre-wrap text-base font-semibold leading-relaxed text-foreground">
            {i + 1}. {q.question_text}
            {q.points != null && <span className="ml-2 whitespace-nowrap text-sm font-normal text-muted-foreground">({q.points} {Number(q.points) === 1 ? 'mark' : 'marks'})</span>}
          </legend>
          <div className="clear-both pt-1">
            {(q.question_type === 'multiple_choice' || q.question_type === 'true_false') && (
              <div className="grid gap-2 sm:grid-cols-2">
                {(q.question_type === 'true_false' ? ['True', 'False'] : q.options ?? []).map((option: string, oi: number) => {
                  const on = work.answers[i] === option;
                  return (
                    <label key={oi} className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border px-4 py-3 text-base transition-colors focus-within:ring-2 focus-within:ring-primary/40 ${on ? 'border-primary bg-primary/10 font-semibold text-foreground' : 'border-border bg-background text-foreground hover:border-primary/40'}`}>
                      <input type="radio" name={`question-${i}`} value={option} checked={on} onChange={() => answer(i, option)} className="h-5 w-5 shrink-0 accent-[var(--primary)]" />
                      <span className="min-w-0 break-words">{option}</span>
                    </label>
                  );
                })}
              </div>
            )}
            {q.question_type === 'coding_blocks' && <CodingBlocks question={q} value={work.answers[i] || ''} onChange={(value) => answer(i, value)} />}
            {q.question_type === 'block_sequence' && <BlockSequencer blocks={q.metadata?.blocks ?? []} value={work.answers[i] || ''} onChange={(value) => answer(i, value)} readOnly={false} />}
            {!['multiple_choice', 'true_false', 'coding_blocks', 'block_sequence'].includes(q.question_type) && (
              q.question_type === 'fill_blank'
                ? <input aria-label={`Answer to question ${i + 1}`} value={work.answers[i] || ''} onChange={(event) => answer(i, event.target.value)} placeholder="Your answer" className={FIELD} />
                : <textarea aria-label={`Answer to question ${i + 1}`} rows={3} value={work.answers[i] || ''} onChange={(event) => answer(i, event.target.value)} placeholder="Your answer" className={FIELD} />
            )}
          </div>
        </fieldset>
      ))}

      {coding && (
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h3 className={HEADING}>Write your code</h3>
            <Link href={`/dashboard/playground?assignmentId=${assignment.id}`} className="inline-flex min-h-11 items-center text-sm font-semibold text-primary">Open the big editor</Link>
          </div>
          <div className="overflow-hidden rounded-xl border border-border">
            <IntegratedCodeRunner language="python" value={work.code} onChange={(value) => change({ code: value || '' })} title={assignment.title} height={320} onRun={() => {}} />
          </div>
        </section>
      )}

      <section className="space-y-3">
        <div>
          <h3 className={HEADING}>{inSteps ? 'Photos of each step' : questions.length || coding ? 'Did it on paper or a computer? Add a photo' : 'Photo of your work'}</h3>
          <p className="mt-0.5 text-sm text-muted-foreground">Put the page flat in good light. You can add more than one.</p>
        </div>
        {(photos.length > 0 || adding > 0) && (
          <ul className={`grid gap-3 ${inSteps ? 'sm:grid-cols-2' : 'grid-cols-2 sm:grid-cols-3'}`}>
            {photos.map((file, i) => (
              <li key={file.url} className="overflow-hidden rounded-xl border border-border bg-background">
                <div className="relative">
                  <button type="button" onClick={() => onPreview(file.url)} aria-label={`Look at photo ${i + 1}`} className="block w-full">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={file.url} alt={`Photo ${i + 1} of your work`} className="aspect-[4/3] w-full bg-muted object-cover" />
                  </button>
                  <button type="button" onClick={() => removeFile(file.url)} aria-label={`Remove photo ${i + 1}`} className="absolute right-1 top-1 flex h-11 w-11 items-center justify-center rounded-full bg-black/70 text-white hover:bg-black"><XMarkIcon className="h-5 w-5" /></button>
                </div>
                {inSteps && (
                  <input aria-label={`What photo ${i + 1} shows`} value={file.caption ?? ''} maxLength={200} placeholder={`Step ${i + 1}: what does it show?`}
                    onChange={(event) => { const caption = event.target.value; setWork((current) => ({ ...current, files: current.files.map((item) => (item.url === file.url ? { ...item, caption } : item)) })); }}
                    className="min-h-11 w-full border-t border-border bg-transparent px-3 text-base text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-inset focus:ring-primary/40" />
                )}
              </li>
            ))}
            {adding > 0 && (
              <li role="status" className="flex aspect-[4/3] flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border text-sm text-muted-foreground">
                <ArrowPathIcon className="h-6 w-6 animate-spin text-primary" /> Adding {adding}…
              </li>
            )}
          </ul>
        )}
        {others.map((file) => (
          <SubmissionAttachmentCard key={file.url} compact url={file.url} name={file.name} integrityStatus={file.integrity_status} onRemove={() => removeFile(file.url)} />
        ))}
        {failed.map((item, i) => (
          <div key={i} role="alert" className="flex flex-wrap items-center justify-between gap-x-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2 text-sm text-foreground">
            <span className="min-w-0 break-words">“{item.file.name}” was not added: {item.why}.</span>
            <span className="flex gap-4">
              <button type="button" onClick={() => void addFiles([item.file])} className="min-h-11 font-semibold text-primary">Try again</button>
              <button type="button" onClick={() => setFailed((current) => current.filter((other) => other !== item))} className="min-h-11 font-semibold text-muted-foreground">Leave it</button>
            </span>
          </div>
        ))}
        {fileNote && <p role="status" className="text-sm text-foreground">{fileNote}</p>}
        <div className="flex flex-col gap-2 sm:flex-row">
          <label className={`flex min-h-14 flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl border-2 px-4 text-base font-bold focus-within:ring-2 focus-within:ring-primary/40 lg:hidden ${work.files.length ? 'border-border bg-background text-foreground' : 'border-primary bg-primary/10 text-primary'}`}>
            <CameraIcon className="h-6 w-6" /> {photos.length ? 'Take another photo' : 'Take a photo'}
            <input type="file" className="sr-only" accept="image/*" capture="environment" onChange={(event) => { void addFiles(event.target.files); event.currentTarget.value = ''; }} />
          </label>
          <label className="flex min-h-12 flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl border border-border bg-background px-4 text-sm font-semibold text-foreground focus-within:ring-2 focus-within:ring-primary/40 hover:border-primary/40">
            {work.files.length ? <PlusIcon className="h-5 w-5" /> : <PhotoIcon className="h-5 w-5" />} Choose photos or a PDF
            <input type="file" className="sr-only" accept="image/*,application/pdf,.pdf" multiple onChange={(event) => { void addFiles(event.target.files); event.currentTarget.value = ''; }} />
          </label>
        </div>
      </section>

      <label className="block space-y-2">
        <span className={HEADING}>{questions.length || coding ? 'Anything to tell your teacher?' : 'Or write your answer'}</span>
        <textarea rows={questions.length || coding ? 2 : 5} value={work.text} onChange={(event) => change({ text: event.target.value })}
          placeholder={questions.length || coding ? 'You can leave this empty' : 'Type your answer or paste a link'} className={FIELD} />
      </label>

      <div className="space-y-2 max-sm:fixed max-sm:inset-x-0 max-sm:bottom-[var(--app-bottom-nav-height)] max-sm:z-40 max-sm:border-t max-sm:border-border max-sm:bg-card max-sm:px-4 max-sm:py-3">
        {problem
          ? <p role="alert" className="flex items-start gap-2 text-sm font-semibold text-rose-700 dark:text-rose-300"><ExclamationTriangleIcon className="mt-0.5 h-4 w-4 shrink-0" /> {problem}</p>
          : <p role="status" className="text-sm text-muted-foreground">{adding ? 'Wait for your photo to finish.' : state.line}</p>}
        <button type="submit" disabled={saving || adding > 0 || !state.ready} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary px-8 text-base font-bold text-primary-foreground hover:opacity-90 disabled:opacity-50 sm:w-auto">
          {saving && <ArrowPathIcon className="h-5 w-5 animate-spin" />}{saving ? 'Sending…' : submission ? 'Send again' : 'Hand in my work'}
        </button>
      </div>
    </form>
  );
}
