/** One file handed in with a piece of work. Mirrors assignment_submissions.attachments. */
export type SubmissionAttachment = {
  url: string;
  name: string;
  type?: string | null;
  size?: number | null;
  file_id?: string;
  storage_path?: string;
  sha256?: string | null;
  integrity_status?: 'sha256_recorded' | 'metadata_only' | 'legacy_preserved' | null;
  scan_status?: 'clean' | 'pending' | 'unavailable';
  /** What the photo shows, for work done in steps. */
  caption?: string;
};

export const MAX_HAND_IN_FILES = 20;

export function attachmentFromUpload(payload: any, displayName: string): SubmissionAttachment {
  const receipt = payload?.data?.receipt;
  if (!receipt?.file_id || !receipt?.url || !receipt?.storage_path) {
    throw new Error('The upload finished without a verification receipt. Please retry this file.');
  }
  return { ...receipt, name: displayName || receipt.name || 'Submission' };
}

/** Every file in a piece of work, once each: the list, the older single file, and the older step photos. */
export function filesOf(work: { attachments?: unknown; file_url?: unknown; answers?: unknown } | null | undefined): SubmissionAttachment[] {
  if (!work) return [];
  const steps = (work.answers as { snapshots?: unknown } | null | undefined)?.snapshots;
  const screen = (work.answers as { screenshot_url?: unknown } | null | undefined)?.screenshot_url;
  const listed = Array.isArray(work.attachments) ? work.attachments : [];
  const all = [
    ...listed,
    ...(typeof work.file_url === 'string' && work.file_url ? [{ url: work.file_url, name: 'Submitted file' }] : []),
    ...(Array.isArray(steps) ? steps : []),
    ...(typeof screen === 'string' && screen ? [{ url: screen, name: 'Screenshot', type: 'image/*' }] : []),
  ] as SubmissionAttachment[];
  const seen = new Set<string>();
  return all.filter((file) => {
    if (!file || typeof file.url !== 'string' || !file.url || seen.has(file.url)) return false;
    seen.add(file.url);
    return true;
  });
}

/** Typed answers only. Older work keeps step photos beside them under a word, not a number. */
export function answersOf(answers: unknown): Record<number, string> {
  if (!answers || typeof answers !== 'object') return {};
  return Object.fromEntries(
    Object.entries(answers).filter(([key]) => /^\d+$/.test(key)).map(([key, value]) => [Number(key), String(value ?? '')]),
  );
}

/**
 * Questions left empty beside a photo were answered on paper, so an answer key alone must not mark them.
 * Without this, a page handed in as a photo would score 0.
 */
export function answeredOnPaper(work: { attachments?: unknown; file_url?: unknown; answers?: unknown; submission_text?: unknown } | null | undefined, questions: number): boolean {
  const typed = Object.values(answersOf(work?.answers)).filter((value) => value.trim()).length;
  return typed < questions && (filesOf(work).length > 0 || !!String(work?.submission_text ?? '').trim());
}

/** Project work also carries links, code and an explanation beside the files. */
export function extrasOf(work: { answers?: unknown } | null | undefined): { links: string[]; code: string; explanation: string } {
  const answers = (work?.answers && typeof work.answers === 'object' ? work.answers : {}) as Record<string, unknown>;
  const words = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
  return {
    links: (Array.isArray(answers.links) ? answers.links : []).map(words).filter((link) => /^https?:\/\//i.test(link)),
    code: words(answers.code) || words(answers.playground_code),
    explanation: words(answers.text_explanation),
  };
}

/** Whether there is anything to hand in, and one plain line about it. A photo alone is always enough. */
export function handInState(input: { questions: number; answered: number; files: number; text: string; code: string }): { ready: boolean; line: string } {
  const { questions, answered, files } = input;
  const photos = files ? `${files} ${files === 1 ? 'file' : 'files'} added` : '';
  const ready = answered > 0 || files > 0 || !!input.text.trim() || !!input.code.trim();
  if (!ready) return { ready, line: questions ? 'Answer a question or add a photo first.' : 'Add a photo or write your answer first.' };
  const done = questions ? (answered || !files ? `${answered} of ${questions} questions answered` : '') : '';
  return { ready, line: [done, photos].filter(Boolean).join(', ') || 'Ready to hand in' };
}
