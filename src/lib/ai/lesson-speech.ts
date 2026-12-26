import { toSpeechText } from './speech-text';

export type SpeechPart = { title: string; words: string };
type Block = Record<string, any>;
const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
const list = (value: unknown): any[] => (Array.isArray(value) ? value : []);
const ending = (words: string): string => (/[.!?:]$/.test(words) ? words : `${words}.`);
const all = (items: string[]): string => items.filter(Boolean).map(ending).join('\n');

/** What a teacher would say for one part of a lesson. Code is looked at, not read out. */
export function partSpeech(block: Block): string {
  const title = text(block.title);
  switch (block.type) {
    case 'text': case 'heading': return text(block.content);
    case 'callout': return all([block.style === 'warning' ? 'Watch out' : block.style === 'challenge' ? 'Here is a challenge' : block.style === 'now' ? 'This is happening now' : 'Remember this', text(block.content)]);
    case 'illustration': return all([title, ...list(block.items).map((item) => [text(item?.label), text(item?.value ?? item?.definition)].filter(Boolean).join('. '))]);
    case 'code-map': return all([title, ...list(block.components).map((item) => `${text(item?.name)}. ${text(item?.description)}`)]);
    case 'key-terms': return all([title || 'New words', ...list(block.terms ?? block.items).map((item) => `${text(item?.term ?? item?.label)}. ${text(item?.definition ?? item?.value)}`)]);
    case 'steps-list': return all([title, ...list(block.steps ?? block.items).map((step, at) => `Step ${at + 1}. ${text(step) || text(step?.text)}`)]);
    case 'activity': return all([title || 'Now it is your turn', text(block.instructions), ...list(block.steps).map((step, at) => `Step ${at + 1}. ${text(step)}`)]);
    case 'quiz': return all([text(block.question), ...list(block.options).map((option, at) => `${'ABCD'[at] ?? at + 1}. ${text(option)}`), 'Choose your answer']);
    case 'assignment-block': return all(['Home practice', title, text(block.instructions)]);
    case 'code': return 'Look at the code on the screen. Guess what it will show, then run it.';
    case 'scratch': return all(['Look at the Scratch blocks on the screen', text(block.instructions)]);
    case 'columns': return all(list(block.columns).map((item) => `${text(item?.title)}. ${text(item?.content)}`));
    case 'table': return title ? `Look at the table. ${title}.` : '';
    default: return '';
  }
}

/** Cut at the end of a sentence, so the voice never stops in the middle of one. */
export function speechPieces(words: string, most = 600): string[] {
  const pieces: string[] = [];
  let piece = '';
  for (const sentence of words.match(/[^.!?]+(?:[.!?]+["”’']?|$)\s*/g) ?? []) {
    if (piece && piece.length + sentence.length > most) { pieces.push(piece.trim()); piece = ''; }
    piece += sentence;
    while (piece.length > most) { const cut = piece.lastIndexOf(' ', most); pieces.push(piece.slice(0, cut > 0 ? cut : most).trim()); piece = piece.slice(cut > 0 ? cut : most); }
  }
  if (piece.trim()) pieces.push(piece.trim());
  return pieces;
}

/** The whole lesson, ready to be read aloud, in the order it is on the page. */
export function lessonSpeech(lesson: { title?: unknown; blocks: Block[]; notes?: unknown }): SpeechPart[] {
  const parts = lesson.blocks.flatMap((block) => {
    const title = text(block.title) || ({ text: '', quiz: 'Question', code: 'Code', scratch: 'Scratch blocks' } as Record<string, string>)[block.type as string] || '';
    return speechPieces(toSpeechText(partSpeech(block), { codeBlocks: 'omit' })).map((words) => ({ title, words }));
  });
  const heard = parts.length ? parts : speechPieces(toSpeechText(text(lesson.notes), { codeBlocks: 'omit' })).map((words) => ({ title: 'Lesson notes', words }));
  return heard.filter((part) => /[a-z]{2}/i.test(part.words));
}
