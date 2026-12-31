/**
 * Saves an exam. When the answers look as if nobody chose them, the server asks first,
 * and the exam opens only after a person says they have been checked.
 */
export async function saveExam(url: string, method: 'POST' | 'PATCH', body: Record<string, unknown>): Promise<{ ok: boolean; json: any }> {
  const send = async (more: Record<string, unknown> = {}) => {
    const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, ...more }) });
    return { ok: res.ok, json: await res.json().catch(() => ({})) };
  };
  const first = await send();
  if (first.ok || first.json?.code !== 'CHECK_ANSWERS') return first;
  if (!window.confirm(`${first.json.error}\n\nOK: yes, open the exam.\nCancel: no, I will check them first.`)) return { ok: false, json: { error: 'The exam was not opened. Check the answers first.' } };
  return send({ answers_checked: true });
}
