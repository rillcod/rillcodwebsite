/** Sent in the browser when a class ends, so its recording is closed at once. */
export const CLASS_ENDED = 'rillcod:class-ended';

/** Ends a live class and says, in one line, what the system recorded. Used inside the class and on the list. */
export async function endLiveClass(sessionId: string): Promise<{ ok: boolean; message: string }> {
  const response = await fetch(`/api/live-sessions/${sessionId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'completed' }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || 'The session could not be ended.');
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(CLASS_ENDED, { detail: sessionId }));
  return {
    ok: !payload.warning,
    message: payload.warning
      ? 'The class ended, but the lesson was not ticked as taught. Tick it in the class plan.'
      : payload.teaching_delivery?.status === 'recorded'
        ? 'Class ended. The lesson is ticked as taught.'
        : payload.teaching_delivery?.status === 'no_student_attendance'
          ? 'Class ended. No learner joined, so the lesson is not ticked as taught.'
          : 'Class ended.',
  };
}
