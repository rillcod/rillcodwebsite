'use client';

import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { Choices, Field, boxLook, labelLook } from '@/components/forms/FormKit';
import { QUESTION_KINDS } from '@/lib/assignments/kinds';

export interface AssignmentQuestion {
  question_text: string;
  question_type: string;
  options: string[];
  correct_answer: string;
  points: number;
  metadata?: {
    /** "When [BLANK] click, move [BLANK] steps" */
    logic_sentence?: string;
    logic_blocks?: string[];
    blocks?: string[];
  };
}

export const emptyQuestion = (): AssignmentQuestion => ({
  question_text: '', question_type: 'multiple_choice', options: ['', '', '', ''], correct_answer: '', points: 5,
  metadata: { logic_sentence: '', logic_blocks: ['', '', ''] },
});

const small = 'grid h-11 w-11 place-items-center rounded-xl border border-border text-muted-foreground hover:bg-muted disabled:opacity-40';

/** Writes the questions of one piece of work. The same editor when it is made and when it is changed. */
export function QuestionsEditor({ questions, onChange }: { questions: AssignmentQuestion[]; onChange: (next: AssignmentQuestion[]) => void }) {
  const update = (i: number, patch: Partial<AssignmentQuestion>) => onChange(questions.map((q, at) => (at === i ? { ...q, ...patch } : q)));
  const move = (i: number, by: -1 | 1) => {
    const next = [...questions];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    onChange(next);
  };
  return (
    <div className="space-y-4">
      {questions.map((q, i) => {
        const options = Array.isArray(q.options) ? q.options : [];
        return (
          <fieldset key={i} className="space-y-4 rounded-xl border border-border bg-muted/20 p-4">
            <legend className="sr-only">Question {i + 1}</legend>
            <div className="flex items-center justify-between gap-2">
              <p className="text-base font-bold text-foreground">Question {i + 1}</p>
              <div className="flex gap-1.5">
                <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move question ${i + 1} up`} className={small}><ArrowUp className="h-4 w-4" /></button>
                <button type="button" onClick={() => move(i, 1)} disabled={i === questions.length - 1} aria-label={`Move question ${i + 1} down`} className={small}><ArrowDown className="h-4 w-4" /></button>
                <button type="button" onClick={() => onChange(questions.filter((_, at) => at !== i))} aria-label={`Remove question ${i + 1}`} className={`${small} text-rose-600 dark:text-rose-400`}><Trash2 className="h-4 w-4" /></button>
              </div>
            </div>
            <Field label="The question">
              <textarea rows={2} value={q.question_text} onChange={(e) => update(i, { question_text: e.target.value })} className={boxLook()} />
            </Field>
            <div className="grid grid-cols-[1fr_6rem] gap-3">
              <Field label="How it is answered">
                <select value={q.question_type} onChange={(e) => update(i, { question_type: e.target.value, options: ['', '', '', ''], correct_answer: '' })} className={boxLook()}>
                  {QUESTION_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
                </select>
              </Field>
              <Field label="Marks">
                <input type="number" inputMode="numeric" min={1} value={q.points} onChange={(e) => update(i, { points: parseInt(e.target.value) || 1 })} className={boxLook()} />
              </Field>
            </div>

            {q.question_type === 'multiple_choice' && (
              <div className="space-y-2">
                <p className={labelLook()}>Choices. Tap the circle beside the right one.</p>
                {options.map((option, at) => {
                  const letter = String.fromCharCode(65 + at);
                  const right = option !== '' && q.correct_answer === option;
                  return (
                    <div key={at} className="flex items-center gap-2">
                      <button type="button" role="radio" aria-checked={right} aria-label={`${letter} is the right answer`} disabled={option === ''} onClick={() => update(i, { correct_answer: option })} className="grid h-11 w-11 shrink-0 place-items-center disabled:opacity-40">
                        <span className={`grid h-6 w-6 place-items-center rounded-full border-2 ${right ? 'border-emerald-600' : 'border-muted-foreground/50'}`}>{right && <span className="h-3 w-3 rounded-full bg-emerald-600" />}</span>
                      </button>
                      <input aria-label={`Choice ${letter}`} value={option}
                        onChange={(e) => update(i, { options: options.map((o, x) => (x === at ? e.target.value : o)), ...(right ? { correct_answer: e.target.value } : {}) })}
                        placeholder={letter} className={`${boxLook()} ${right ? 'border-emerald-600' : ''}`} />
                    </div>
                  );
                })}
              </div>
            )}
            {q.question_type === 'true_false' && (
              <Choices label="The right answer" name={`tf-${i}`} value={q.correct_answer} onChange={(v) => update(i, { correct_answer: v })} options={[{ value: 'True', label: 'True' }, { value: 'False', label: 'False' }]} />
            )}
            {(q.question_type === 'fill_blank' || q.question_type === 'essay') && (
              <Field label={q.question_type === 'essay' ? 'What a good answer says' : 'The right answer'}>
                <input value={q.correct_answer} onChange={(e) => update(i, { correct_answer: e.target.value })} className={boxLook()} />
              </Field>
            )}
            {q.question_type === 'coding_blocks' && (
              <>
                <Field label="The sentence" hint="Type [BLANK] where a block should go.">
                  <input value={q.metadata?.logic_sentence ?? ''} onChange={(e) => update(i, { metadata: { ...q.metadata, logic_sentence: e.target.value } })} placeholder="When [BLANK] clicked, move [BLANK] steps" className={boxLook()} />
                </Field>
                <Field label="The blocks to choose from" hint="Put a comma between them.">
                  <input value={q.metadata?.logic_blocks?.join(', ') ?? ''} onChange={(e) => update(i, { metadata: { ...q.metadata, logic_blocks: e.target.value.split(',').map((s) => s.trim()) } })} placeholder="Green Flag, 10, Space Key" className={boxLook()} />
                </Field>
                <Field label="The right blocks, in order" hint="Put a comma between them.">
                  <input value={q.correct_answer} onChange={(e) => update(i, { correct_answer: e.target.value })} placeholder="Green Flag, 10" className={boxLook()} />
                </Field>
              </>
            )}
            {q.question_type === 'block_sequence' && (
              <>
                <Field label="All the blocks" hint="One on each line. You may add some wrong ones.">
                  <textarea rows={4} value={(q.metadata?.blocks ?? []).join('\n')} onChange={(e) => update(i, { metadata: { ...q.metadata, blocks: e.target.value.split('\n') } })} placeholder={'When green flag clicked\nmove 10 steps\nturn 90 degrees'} className={boxLook()} />
                </Field>
                <Field label="The right order" hint="Put a comma between them.">
                  <input value={q.correct_answer} onChange={(e) => update(i, { correct_answer: e.target.value })} placeholder="When green flag clicked, move 10 steps" className={boxLook()} />
                </Field>
              </>
            )}
          </fieldset>
        );
      })}
      <button type="button" onClick={() => onChange([...questions, emptyQuestion()])} className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-primary/50 px-4 text-sm font-bold text-primary hover:bg-primary/5">
        <Plus className="h-4 w-4" /> Add {questions.length ? 'another' : 'a'} question
      </button>
    </div>
  );
}

/** Drops empty questions and stray blank lines before saving. */
export const questionsToSave = (questions: AssignmentQuestion[]) => {
  const written = questions.filter((q) => q.question_text.trim()).map((q) => (q.metadata?.blocks ? { ...q, metadata: { ...q.metadata, blocks: q.metadata.blocks.map((b) => b.trim()).filter(Boolean) } } : q));
  return written.length ? written : null;
};
