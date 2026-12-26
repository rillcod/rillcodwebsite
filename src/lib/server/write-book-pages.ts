import 'server-only';
import { generateTextFreeFirst } from '@/lib/ai/text-free-first';
import { safeParseJSON } from '@/lib/ai/generate-core';
import { markQuiz, PAGE_WRITER, pageProblems, pagesFrom, pagesPrompt, readerProblems, sitQuiz, sourceAbout, type BookPage, type PageCourse, type PageLesson, type PageProblem } from '@/lib/workbook/book-page';

/** Asks for JSON and gives back what was read, or null. It never throws. */
export type Ask = (system: string, prompt: string) => Promise<unknown>;
const askAI: Ask = async (system, prompt) => {
  // The free allowance is counted by the minute, so a busy moment passes. Wait once, then try again.
  for (const wait of [0, 20_000]) {
    if (wait) await new Promise((done) => setTimeout(done, wait));
    const answer = await generateTextFreeFirst(system, prompt, true, { maxOutputTokens: 14_000, temperature: 0.5, minLength: 20 }).catch(() => null);
    try { if (answer?.text) return safeParseJSON(answer.text); } catch { /* Cut short or not JSON: ask again. */ }
  }
  return null;
};

/** Three lessons in one answer: enough to keep them different, few enough that no answer is cut short. */
const TOGETHER = 3;

/**
 * Writes the activity pages for these lessons. Each page is checked, sent back once with what was
 * wrong, and its questions are answered by a second reader. A lesson still left gets one more
 * try alone. A page that still is not right is left out.
 */
export async function writeBookPages(place: PageCourse, lessons: readonly PageLesson[], used: readonly string[], source = '', ask: Ask = askAI): Promise<{ pages: Map<number, BookPage>; left: Array<{ week: number; why: string }> }> {
  const pages = new Map<number, BookPage>();
  const why = new Map<number, string>();
  const titles = [...used];
  const groups = Array.from({ length: Math.ceil(lessons.length / TOGETHER) }, (_, at) => lessons.slice(at * TOGETHER, (at + 1) * TOGETHER));

  const take = async (group: readonly PageLesson[], putRight?: ReadonlyMap<number, readonly PageProblem[]>, last?: ReadonlyMap<number, BookPage>) => {
    const words = group.map((lesson) => `${lesson.topic} ${lesson.points.join(' ')}`).join(' ');
    const written = pagesFrom(await ask(PAGE_WRITER, pagesPrompt(place, group, titles, sourceAbout(source, words), putRight, last)), group);
    // Questions first: a wrong answer in print is worse than a question fewer.
    if (!written.size) return { written, wrong: new Map<number, PageProblem[]>() };
    const { asked, prompt } = sitQuiz(written);
    const read = await ask('You are a careful teacher checking a workbook before it is printed. You return only JSON.', prompt);
    return { written: markQuiz(written, asked, read), wrong: readerProblems(read) };
  };
  // The reader can be mistaken too, so what it says sends a page back once and never throws it away.
  const sort = (group: readonly PageLesson[], { written, wrong }: Awaited<ReturnType<typeof take>>, last = false) => {
    const again = new Map<number, readonly PageProblem[]>();
    for (const lesson of group) {
      const page = written.get(lesson.week);
      const problems = page ? [...pageProblems(page, titles), ...(last ? [] : wrong.get(lesson.week) ?? [])] : [{ blocks: true, words: 'It was not written.' }];
      if (page && !problems.some((item) => item.blocks)) { pages.set(lesson.week, page); titles.push(page.title); why.delete(lesson.week); }
      else { again.set(lesson.week, problems); why.set(lesson.week, problems.find((item) => item.blocks)!.words); }
    }
    return again;
  };

  // Two at a time: quick, and kind to the free allowance.
  for (let at = 0; at < groups.length; at += 2) {
    const now = groups.slice(at, at + 2);
    const first = await Promise.all(now.map((group) => take(group)));
    const again = now.map((group, i) => sort(group, first[i]));
    const second = await Promise.all(now.map((group, i) => (again[i].size ? take(group.filter((lesson) => again[i].has(lesson.week)), again[i], first[i].written) : null)));
    now.forEach((group, i) => { if (second[i]) sort(group.filter((lesson) => again[i].has(lesson.week)), second[i]!, true); });
  }
  // A lesson still left gets one try on its own, so nobody has to press the button again.
  // When nothing at all came back the AI is away, and asking more would only keep people waiting.
  const alone = pages.size ? lessons.filter((lesson) => why.has(lesson.week)) : [];
  for (let at = 0; at < alone.length; at += 2) {
    const now = alone.slice(at, at + 2);
    const tries = await Promise.all(now.map((lesson) => take([lesson], new Map([[lesson.week, [{ blocks: true, words: why.get(lesson.week)! }]]]))));
    now.forEach((lesson, i) => sort([lesson], tries[i], true));
  }
  return { pages, left: [...why].map(([week, words]) => ({ week, why: words })) };
}
