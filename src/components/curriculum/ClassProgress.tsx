"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowPathIcon } from "@/lib/icons";

type Advice = {
  avg_score: number | null;
  submission_count: number;
  narrative: string;
  weak_topics: { title: string; avg_score: number }[];
};

const LINK = "min-h-11 px-1 text-sm font-bold text-primary hover:underline disabled:opacity-50";

/** One class using these topics: how its learners are doing, and what to do about it. */
export function ClassProgress({
  classId,
  name,
  term,
  courseId,
  href,
  onReview,
  onRemove,
}: {
  classId: string | null;
  name: string;
  term?: string | null;
  courseId: string;
  href: string | null;
  /** Put a short review of these into the next lesson. */
  onReview: (topics: string[]) => void;
  onRemove: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<"idle" | "loading" | "failed">("idle");
  const [advice, setAdvice] = useState<Advice | null>(null);

  async function load() {
    setState("loading");
    try {
      const res = await fetch("/api/ai/lane-suggest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ class_id: classId, course_id: courseId }),
      });
      if (!res.ok) throw new Error();
      setAdvice(await res.json());
      setState("idle");
    } catch {
      setState("failed");
    }
  }

  return (
    <li className="px-3.5 py-2 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-x-4">
        <span className="min-w-0 py-1.5">
          <span className="font-bold text-foreground">{name}</span>
          {term && <span className="text-muted-foreground"> · {term}</span>}
        </span>
        <span className="flex gap-4">
          {classId && (
            <button
              type="button"
              aria-expanded={open}
              onClick={() => {
                setOpen(!open);
                if (!open && !advice && state !== "loading") void load();
              }}
              className={LINK}
            >
              {open ? "Close" : "How are they doing?"}
            </button>
          )}
          {href && (
            <Link href={href} className={`inline-flex items-center ${LINK}`}>
              Open
            </Link>
          )}
        </span>
      </div>
      {open && (
        <div className="mb-1.5 mt-1 space-y-2 rounded-xl bg-muted p-3 leading-6" aria-live="polite">
          {state === "loading" && (
            <p className="flex items-center gap-2 text-foreground">
              <ArrowPathIcon className="h-4 w-4 animate-spin text-primary" /> Looking at their marks…
            </p>
          )}
          {state === "failed" && (
            <p className="text-foreground">
              Their marks could not be loaded.{" "}
              <button type="button" onClick={() => void load()} className={LINK}>
                Try again
              </button>
            </p>
          )}
          {advice && state === "idle" && (
            <>
              {advice.avg_score !== null && (
                <p className="font-bold text-foreground">
                  Average {advice.avg_score}% from {advice.submission_count} marked{" "}
                  {advice.submission_count === 1 ? "piece" : "pieces"} of work
                </p>
              )}
              <p className="text-foreground">{advice.narrative}</p>
              {advice.weak_topics.length > 0 && (
                <>
                  <ul className="list-disc pl-5 text-foreground">
                    {advice.weak_topics.map((topic) => (
                      <li key={topic.title}>
                        {topic.title}: {topic.avg_score}%
                      </li>
                    ))}
                  </ul>
                  <button
                    type="button"
                    onClick={() => onReview(advice.weak_topics.map((topic) => topic.title))}
                    className="min-h-11 rounded-xl border border-border bg-background px-3.5 font-bold text-foreground hover:bg-card"
                  >
                    Review these in the next lesson
                  </button>
                </>
              )}
            </>
          )}
          <button type="button" onClick={onRemove} className="block min-h-11 text-left font-bold text-rose-700 hover:underline dark:text-rose-300">
            Remove this class&apos;s plan
          </button>
        </div>
      )}
    </li>
  );
}
