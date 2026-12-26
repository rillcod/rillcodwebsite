export type GradingReviewFilter = 'priority' | 'ai_ready' | 'manual';

export type GradingReviewItem = {
  id: string;
  status?: string | null;
  submitted_at?: string | null;
  ai_suggested_grade?: number | null;
};

function reviewPriority(item: GradingReviewItem): number {
  if (item.status === 'late') return 0;
  if (item.ai_suggested_grade == null) return 1;
  return 2;
}

/** Late and manual exceptions come first; AI-ready work remains one filter away. */
export function buildGradingReviewQueue<T extends GradingReviewItem>(
  items: readonly T[],
  filter: GradingReviewFilter,
): T[] {
  const filtered = items.filter((item) => {
    if (filter === 'ai_ready') return item.ai_suggested_grade != null;
    if (filter === 'manual') return item.ai_suggested_grade == null;
    return true;
  });

  return [...filtered].sort((left, right) => {
    const priority = reviewPriority(left) - reviewPriority(right);
    if (priority !== 0) return priority;
    const leftTime = new Date(left.submitted_at ?? 0).getTime();
    const rightTime = new Date(right.submitted_at ?? 0).getTime();
    return leftTime - rightTime || left.id.localeCompare(right.id);
  });
}

type Paper = { key: string; kind: string; title: string; where: string; at: string | null; href?: string; assignmentId?: string; examId?: string };
export type Pile = Omit<Paper, 'at'> & { count: number; since: string | null };

/** One line for each piece of work, the longest wait first. It opens at the paper that waited longest. */
export function pilesOf(papers: Paper[]): Pile[] {
  const piles = new Map<string, Pile>();
  for (const { at, ...paper } of papers) {
    const pile = piles.get(paper.key);
    if (!pile) piles.set(paper.key, { ...paper, count: 1, since: at });
    else {
      pile.count += 1;
      if (at && (!pile.since || at < pile.since)) { pile.since = at; pile.href = paper.href; }
    }
  }
  return [...piles.values()].sort((a, b) => (a.since ?? '9').localeCompare(b.since ?? '9') || a.title.localeCompare(b.title));
}
