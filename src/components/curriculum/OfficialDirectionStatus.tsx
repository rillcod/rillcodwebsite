"use client";

import { CheckCircleIcon, ExclamationTriangleIcon } from "@/lib/icons";

export type OfficialRelease = {
  id: string;
  title: string;
  release_number: number | null;
  change_summary: string | null;
  published_at: string | null;
  academic_session: string | null;
  effective_term_number: number | null;
  audience_label?: string | null;
  grade_key?: string | null;
};

/** What the office still has to do, worked out by the release screen itself. */
export type ReleaseWaiting = { step: string; title: string };

/** One quiet line on the course: the next step, or that there is nothing left to do. */
export function OfficialDirectionStatus({
  loading,
  release,
  waiting,
  onOpen,
  onWrite,
}: {
  loading: boolean;
  release: OfficialRelease | null;
  waiting?: ReleaseWaiting | null;
  /** Opens the release part of this course. */
  onOpen: () => void;
  /** Opens the window that writes topics. */
  onWrite: () => void;
}) {
  if (loading) return <div className="m-3.5 h-5 animate-pulse rounded bg-muted" />;

  const released = release?.published_at
    ? new Date(release.published_at).toLocaleDateString("en-GB", { day: "numeric", month: "long" })
    : "";
  const line = !release
    ? { title: "Written, not released yet", more: "Classes can teach it once you release it.", action: "Release it", attention: true }
    : waiting
      ? { title: waiting.title, more: "", action: waiting.step === "write" ? "Write it" : waiting.step === "missing" ? "See what is missing" : waiting.step === "share" ? "Give it to them" : "Look and release", attention: true }
      : { title: "Schools have these topics", more: released && `Released ${released}.`, action: "Who has it", attention: false };
  const Icon = line.attention ? ExclamationTriangleIcon : CheckCircleIcon;

  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 px-3.5 py-1.5 text-sm">
      <p className="flex min-h-9 min-w-0 flex-1 basis-56 items-center gap-2 leading-5 text-foreground">
        <Icon className={`h-5 w-5 shrink-0 ${line.attention ? "text-amber-600 dark:text-amber-400" : "text-emerald-600 dark:text-emerald-400"}`} />
        <span>
          <strong>{line.title}</strong>
          {line.more && <span className="text-muted-foreground"> · {line.more}</span>}
        </span>
      </p>
      {line.action && (
        <button type="button" onClick={release && waiting?.step === "write" ? onWrite : onOpen} className="min-h-11 font-bold text-primary hover:underline">
          {line.action}
        </button>
      )}
    </div>
  );
}
