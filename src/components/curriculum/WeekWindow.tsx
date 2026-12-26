"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import BodyPortal, { useOverlayScrollLock } from "@/components/ui/BodyPortal";
import { ArrowDownTrayIcon, ArrowPathIcon, PencilIcon, PrinterIcon, SparklesIcon, XMarkIcon } from "@/lib/icons";
import { withAnswer, type WeekAsk } from "@/lib/curriculum/week-ai";
import { savedPage } from "@/lib/workbook/book-page";
import { hasLesson, weekDraft, weekSections, type WeekDraft } from "@/lib/curriculum/week-edit";

const SMALL_BUTTON =
  "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-border bg-background px-3.5 text-sm font-bold text-foreground transition-colors hover:bg-muted disabled:opacity-50";
const MAIN_BUTTON =
  "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50";
const BOX =
  "w-full rounded-xl border border-border bg-background px-3 py-2.5 text-base leading-6 text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none sm:text-sm";

type Neighbour = { label: string; topic: string; draft?: WeekDraft } | null;

function WeekReader({ draft }: { draft: WeekDraft }) {
  return (
    <>
      {weekSections(draft).map((section) => {
        const List = section.kind === "steps" ? "ol" : "ul";
        return (
          <section key={section.title}>
            <h3 className="text-sm font-bold text-foreground">{section.title}</h3>
            <div className="mt-1.5 text-sm leading-6 text-foreground/85">
              {section.kind === "text" ? (
                section.lines.map((line, index) => <p key={index}>{line}</p>)
              ) : (
                <List className={`space-y-1 pl-5 marker:text-muted-foreground ${section.kind === "steps" ? "list-decimal" : "list-disc"}`}>
                  {section.lines.map((line, index) => (
                    <li key={index}>{line}</li>
                  ))}
                </List>
              )}
            </div>
          </section>
        );
      })}
    </>
  );
}

function WeekEditor({ draft, first, set }: { draft: WeekDraft; first: WeekDraft; set: (key: keyof WeekDraft, value: string) => void }) {
  const line = (key: keyof WeekDraft, label: string, props: { hint?: string; type?: string } = {}) => (
    <label className="block text-sm font-bold text-foreground">
      {label}
      <input
        type={props.type ?? "text"}
        value={draft[key]}
        placeholder={props.hint}
        onChange={(event) => set(key, event.target.value)}
        className={`mt-1.5 font-normal ${BOX}`}
      />
    </label>
  );
  const area = (key: keyof WeekDraft, label: string, props: { hint?: string; rows?: number } = {}) => (
    <label className="block text-sm font-bold text-foreground">
      {label}
      <textarea
        rows={Math.min(8, Math.max(props.rows ?? 3, first[key].split("\n").length + 1))}
        value={draft[key]}
        placeholder={props.hint ?? "One on each line"}
        onChange={(event) => set(key, event.target.value)}
        className={`mt-1.5 resize-y font-normal ${BOX}`}
      />
    </label>
  );
  return (
    <div className="space-y-4">
      {line("topic", "Topic")}
      {area("points", "Points to teach")}
      {area("goals", "Learners will be able to", { rows: 2 })}
      {area("teacher", "What the teacher does")}
      {area("learners", "What learners do")}
      {area("check", "How to know they have learned it", { rows: 2, hint: "What the teacher looks for" })}
      {area("homework", "Before next class", { rows: 2, hint: "One small thing to do at home" })}
      <details className="group rounded-xl border border-border">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between px-3.5 text-sm font-bold text-foreground [&::-webkit-details-marker]:hidden">
          Class work, project and things needed
          <span className="text-primary group-open:hidden">Show</span>
          <span className="hidden text-primary group-open:inline">Hide</span>
        </summary>
        <div className="space-y-4 border-t border-border p-3.5">
          {area("classWork", "Class work", { hint: "What they do in class" })}
          {area("materials", "Things needed")}
          {line("projectTitle", "Project name", { hint: "Leave empty if there is no project" })}
          {area("project", "What the project is", { rows: 2, hint: "In one or two sentences" })}
          {area("handIn", "What they hand in", { rows: 2 })}
          {area("tips", "Teaching tips", { rows: 2 })}
          {first.covers && area("covers", "What it covers")}
          {first.questions && area("questions", "Questions to ask")}
          {first.prepare && area("prepare", "Get ready before class")}
          {line("minutes", "Minutes", { type: "number" })}
        </div>
      </details>
    </div>
  );
}

export function WeekWindow({
  week,
  where,
  taught,
  canEdit,
  onSave,
  onAskAI,
  onWritePage,
  start,
  onWriteTerm,
  onClose,
  onPrint,
  onPdf,
  pdfBusy,
  previous,
  next,
  onStep,
}: {
  week: Record<string, any>;
  /** "Second Term, week 3, 18 to 22 Jan" */
  where: string;
  taught: string;
  canEdit: boolean;
  /** Says whether it was saved. The window stays open on a failure so nothing typed is lost. */
  onSave: (draft: WeekDraft) => Promise<boolean>;
  /** The assistant's words for the boxes, or null when it could not help. */
  onAskAI: (draft: WeekDraft, ask: WeekAsk) => Promise<Partial<WeekDraft> | null>;
  /** Writes this lesson's page in the activity book again. True when it was saved. */
  onWritePage?: () => Promise<boolean>;
  /** Open already in editing, with these words waiting to be saved. */
  start?: WeekDraft | null;
  onWriteTerm: () => void;
  onClose: () => void;
  onPrint: () => void;
  onPdf: () => void;
  pdfBusy: boolean;
  previous: Neighbour;
  next: Neighbour;
  onStep: (direction: "previous" | "next") => void;
}) {
  const stored = useMemo(() => weekDraft(week), [week]);
  const [draft, setDraft] = useState<WeekDraft | null>(start ?? null);
  const [asking, setAsking] = useState<WeekAsk | null>(null);
  const [beforeAI, setBeforeAI] = useState<WeekDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const closeButton = useRef<HTMLButtonElement>(null);
  const [writingPage, setWritingPage] = useState(false);
  const page = useMemo(() => savedPage(week), [week]);
  const editing = draft !== null;
  const dirty = editing && (Object.keys(stored) as (keyof WeekDraft)[]).some((key) => draft[key] !== stored[key]);

  useOverlayScrollLock(true);

  const leave = (then: () => void) => {
    if (saving || asking) return;
    if (dirty && !window.confirm("Leave without saving what you changed?")) return;
    setDraft(null);
    setBeforeAI(null);
    then();
  };
  const closeRef = useRef(() => leave(onClose));
  useEffect(() => {
    closeRef.current = () => leave(onClose);
  });

  useEffect(() => {
    const from = document.activeElement as HTMLElement | null;
    closeButton.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeRef.current();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      from?.focus?.({ preventScroll: true });
    };
  }, []);

  /** Save, then stay here to read it or go straight on to change the next week. */
  async function save(goOn = false) {
    if (!draft) return;
    if (dirty) {
      setSaving(true);
      const saved = await onSave(draft);
      setSaving(false);
      if (!saved) return;
    }
    setBeforeAI(null);
    setDraft(goOn ? next?.draft ?? null : null);
    if (goOn) onStep("next");
  }

  async function askAI(ask: WeekAsk) {
    const now = draft ?? stored;
    setDraft(now);
    setAsking(ask);
    const answer = await onAskAI(now, ask);
    setAsking(null);
    if (!answer) return;
    setBeforeAI(now);
    setDraft(withAnswer(now, answer, ask));
  }

  return (
    <BodyPortal>
      <div className="fixed inset-0 z-[200] flex flex-col justify-end md:flex-row print:hidden">
        <div className="absolute inset-0 bg-black/50" onClick={() => leave(onClose)} />
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="week-window-title"
          className="relative flex h-[92dvh] w-full flex-col overflow-hidden rounded-t-2xl border-t border-border bg-background shadow-2xl md:h-full md:max-w-xl md:rounded-none md:border-l md:border-t-0"
        >
          <header className="flex shrink-0 items-start gap-3 border-b border-border bg-card px-4 py-3 sm:px-5">
            <div className="min-w-0 flex-1 py-1">
              <p className="text-sm text-muted-foreground">
                {where}
                {taught && <span className={`font-bold ${taught === "Skipped" ? "text-amber-800 dark:text-amber-300" : "text-emerald-700 dark:text-emerald-400"}`}> · {taught}</span>}
              </p>
              <h2 id="week-window-title" className="mt-0.5 text-lg font-bold leading-6 text-foreground">
                {week.topic || "No topic yet"}
              </h2>
            </div>
            {canEdit && !editing && (
              <button type="button" onClick={() => setDraft(stored)} className={SMALL_BUTTON}>
                <PencilIcon className="h-4 w-4" /> Edit
              </button>
            )}
            <button
              ref={closeButton}
              type="button"
              onClick={() => leave(onClose)}
              aria-label="Close this week"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <XMarkIcon className="h-6 w-6" />
            </button>
          </header>

          <div key={`${where}-${editing}`} className="flex-1 overflow-y-auto overflow-x-hidden p-4 sm:p-5">
            {editing ? (
              <>
                <div className="mb-4 rounded-xl bg-muted p-3" aria-live="polite">
                  {asking ? (
                    <p className="flex min-h-11 items-center gap-2 text-sm text-foreground">
                      <ArrowPathIcon className="h-5 w-5 animate-spin text-primary" /> Writing. This takes about half a minute.
                    </p>
                  ) : beforeAI ? (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm text-foreground">Read it, change what you like, then save.</p>
                      <button
                        type="button"
                        onClick={() => {
                          setDraft(beforeAI);
                          setBeforeAI(null);
                        }}
                        className={SMALL_BUTTON}
                      >
                        Undo
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-2">
                      <button type="button" onClick={() => void askAI("fill")} className={SMALL_BUTTON}>
                        <SparklesIcon className="h-4 w-4" /> Fill empty boxes
                      </button>
                      <button type="button" onClick={() => void askAI("new")} className={SMALL_BUTTON}>
                        <SparklesIcon className="h-4 w-4" /> Try another topic
                      </button>
                    </div>
                  )}
                </div>
                <fieldset disabled={!!asking || saving} className="min-w-0">
                  <WeekEditor
                    key={beforeAI ? "ai" : "own"}
                    draft={draft}
                    first={beforeAI ? draft : stored}
                    set={(key, value) => setDraft((old) => (old ? { ...old, [key]: value } : old))}
                  />
                </fieldset>
              </>
            ) : (
              <div className="space-y-5">
                <WeekReader draft={stored} />
                {page && (
                  <section>
                    <h3 className="text-sm font-bold text-foreground">Page in the activity book: {page.title}</h3>
                    <div className="mt-1.5 space-y-1.5 text-sm leading-6 text-foreground/85">
                      <p>At the end: {page.end}</p>
                      <p>Example: {page.see}</p>
                      <ol className="list-decimal space-y-1 pl-5 marker:text-muted-foreground">
                        {page.steps.map((step, index) => (
                          <li key={index}>
                            {step.say}
                            {step.choices.length > 0 && ` (${step.choices.join(", ")})`}
                            <span className="block text-muted-foreground">Answer: {step.answer}</span>
                          </li>
                        ))}
                      </ol>
                    </div>
                    {canEdit && onWritePage && (
                      <button
                        type="button"
                        disabled={writingPage}
                        onClick={() => {
                          setWritingPage(true);
                          void onWritePage().finally(() => setWritingPage(false));
                        }}
                        className={`mt-3 ${SMALL_BUTTON}`}
                      >
                        <SparklesIcon className="h-4 w-4" /> {writingPage ? "Writing. About a minute…" : "Write this page again"}
                      </button>
                    )}
                  </section>
                )}
                {!hasLesson(week) && (
                  <div className="rounded-xl border border-dashed border-border p-4 text-sm leading-6 text-muted-foreground">
                    There is no lesson for this week yet.
                    {canEdit && (
                      <div className="mt-3 flex flex-wrap gap-2">
                        <button type="button" onClick={() => void askAI("fill")} className={MAIN_BUTTON}>
                          <SparklesIcon className="h-4 w-4" /> Write this lesson
                        </button>
                        <button type="button" onClick={() => setDraft(stored)} className={SMALL_BUTTON}>
                          Type it in
                        </button>
                        <button type="button" onClick={onWriteTerm} className={SMALL_BUTTON}>
                          Write the whole term
                        </button>
                      </div>
                    )}
                  </div>
                )}
                <div className="flex flex-wrap gap-2 border-t border-border pt-4">
                  <button type="button" onClick={onPrint} className={SMALL_BUTTON}>
                    <PrinterIcon className="h-4 w-4" /> Print
                  </button>
                  <button type="button" onClick={onPdf} disabled={pdfBusy} className={SMALL_BUTTON}>
                    <ArrowDownTrayIcon className="h-4 w-4" /> {pdfBusy ? "Preparing…" : "Save as PDF"}
                  </button>
                </div>
              </div>
            )}
          </div>

          <footer className="flex shrink-0 gap-2 border-t border-border bg-card px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3">
            {editing ? (
              <>
                <button type="button" disabled={saving || !!asking} onClick={() => leave(() => undefined)} className={next?.draft ? SMALL_BUTTON : `flex-1 ${SMALL_BUTTON}`}>
                  Cancel
                </button>
                <button type="button" disabled={saving || !!asking || !draft.topic.trim()} onClick={() => void save()} className={`flex-1 ${MAIN_BUTTON}`}>
                  {saving ? "Saving…" : "Save"}
                </button>
                {next?.draft && (
                  <button type="button" disabled={saving || !!asking || !draft.topic.trim()} onClick={() => void save(true)} className={`flex-1 ${SMALL_BUTTON}`}>
                    Save and next
                  </button>
                )}
              </>
            ) : (
              ([
                ["previous", previous, "Previous"],
                ["next", next, "Next"],
              ] as const).map(([direction, entry, word]) => (
                <button
                  key={direction}
                  type="button"
                  disabled={!entry}
                  onClick={() => onStep(direction)}
                  className={`min-h-12 min-w-0 flex-1 rounded-xl border border-border bg-background px-3 py-1.5 transition-colors enabled:hover:bg-muted disabled:opacity-40 ${
                    direction === "next" ? "text-right" : "text-left"
                  }`}
                >
                  <span className="block text-xs text-muted-foreground">{entry ? `${word}: ${entry.label}` : word}</span>
                  <span className="block truncate text-sm font-bold text-foreground">{entry?.topic ?? (direction === "next" ? "This is the last week" : "This is the first week")}</span>
                </button>
              ))
            )}
          </footer>
        </div>
      </div>
    </BodyPortal>
  );
}
