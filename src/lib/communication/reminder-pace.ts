const HOUR = 60 * 60 * 1000;

/**
 * How long to wait before chasing the same unanswered message again. The first day is
 * close together because an answer is still useful; after that once a day, and after a
 * week once a week. An hourly reminder that never stopped sent about 1,900 alerts for
 * three cases in two weeks, and nobody reads the alert after the tenth.
 */
export function reminderGapMs(overdueMs: number): number {
  if (overdueMs < 24 * HOUR) return 4 * HOUR;
  if (overdueMs < 7 * 24 * HOUR) return 24 * HOUR;
  return 7 * 24 * HOUR;
}

/** Whether a conversation last chased at `lastReminder` may be chased again now. */
export function mayRemindAgain(dueAt: string, lastReminder: string | null, now: Date): boolean {
  if (!lastReminder) return true;
  const last = new Date(lastReminder).getTime();
  return now.getTime() - last >= reminderGapMs(last - new Date(dueAt).getTime());
}
