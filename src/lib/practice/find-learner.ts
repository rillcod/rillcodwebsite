import { normTokens, tokenMatches } from '@/lib/parent-claim/name-match';

type Named = { id: string; full_name: string | null };

/** The one learner this name means. Every word typed must fit; two possible children means ask again. */
export function findLearner<T extends Named>(typed: string, learners: readonly T[]): { found: T | null; several: boolean } {
  const words = normTokens(typed).filter((word) => word.length > 1);
  if (!words.length) return { found: null, several: false };
  const fits = (same: (a: string, b: string) => boolean) => learners.filter((item) => {
    const name = normTokens(item.full_name ?? '');
    return words.every((word) => name.some((part) => same(word, part)));
  });
  const exact = fits((a, b) => a === b);
  const list = exact.length ? exact : fits(tokenMatches);
  return { found: list.length === 1 ? list[0] : null, several: list.length > 1 };
}
