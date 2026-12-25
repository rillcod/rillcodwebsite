"use client";

import { useEffect, useState } from "react";
import { READY_TRACKS, type ReadyRow, type ReadyTerm } from "@/lib/curriculum/ready-topics";

/** The library rows of one track. Kept once loaded, so going back to a track is instant. */
export function useReadyRows(track: number | null) {
  const [saved, setSaved] = useState<Record<number, ReadyRow[]>>({});
  const [failed, setFailed] = useState<number | null>(null);
  const rows = track ? saved[track] : undefined;
  const retry = () => setFailed(null);
  useEffect(() => {
    if (!track || rows || failed === track) return;
    let left = false;
    fetch(`/api/platform-syllabus-template?lane_index=${track}`)
      .then((res) => (res.ok ? res.json() : Promise.reject()))
      .then((json) => !left && setSaved((all) => ({ ...all, [track]: json.data?.rows ?? [] })))
      .catch(() => !left && setFailed(track));
    return () => {
      left = true;
    };
  }, [track, rows, failed]);
  return { rows, failed: failed !== null && failed === track, retry };
}

export function ReadyTopics({
  track,
  onTrack,
  terms,
  loading,
  failed,
  onRetry,
  onUse,
}: {
  track: number | null;
  onTrack: (track: number | null) => void;
  /** Null for a term the library has nothing for. */
  terms: { name: string; plan: ReadyTerm | null }[];
  loading: boolean;
  failed: boolean;
  onRetry: () => void;
  /** Put them in as they are, without AI. */
  onUse: () => void;
}) {
  const usable = terms.length > 0 && terms.every((term) => term.plan);
  return (
    <div className="space-y-3">
      <select
        value={track ?? ""}
        onChange={(event) => onTrack(Number(event.target.value) || null)}
        aria-label="Ready topics"
        className="min-h-11 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground"
      >
        <option value="">Choose a subject</option>
        {READY_TRACKS.map((row) => (
          <option key={row.id} value={row.id}>
            {row.name}
          </option>
        ))}
      </select>
      {failed ? (
        <p className="text-sm text-foreground">
          The topics could not be loaded.{" "}
          <button type="button" onClick={onRetry} className="min-h-11 font-bold text-primary hover:underline">
            Try again
          </button>
        </p>
      ) : (
        loading && <p className="text-sm text-muted-foreground">Loading the topics…</p>
      )}
      {track &&
        !loading &&
        !failed &&
        terms.map(({ name, plan }) => (
          <div key={name} className="rounded-xl border border-border p-3 text-sm">
            <p className="font-bold text-foreground">{name}</p>
            {plan ? (
              <>
                <ol className="mt-1 list-decimal space-y-0.5 pl-6 leading-6 text-foreground/85">
                  {plan.weeks.map((week, index) => (
                    <li key={index}>{week.topic}</li>
                  ))}
                </ol>
                {plan.left.length > 0 && (
                  <p className="mt-2 text-xs leading-5 text-muted-foreground">
                    No room this term for: {plan.left.join(", ")}. Choose more weeks under More options to include {plan.left.length === 1 ? "it" : "them"}.
                  </p>
                )}
              </>
            ) : (
              <p className="mt-1 leading-6 text-muted-foreground">There are no ready topics for this part of the course. Choose another subject or let the assistant choose.</p>
            )}
          </div>
        ))}
      {track && usable && (
        <button type="button" onClick={onUse} className="min-h-11 text-left text-sm font-bold text-primary hover:underline">
          Put these topics in now, without AI. Add the lessons later.
        </button>
      )}
    </div>
  );
}
