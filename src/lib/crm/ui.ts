/** Counts and matching for the contacts service. */

import type { CrmPipelineStage } from '@/lib/crm/stages';

type StageCounts = { total: number; parents: number; students: number } & Record<CrmPipelineStage, number>;

export function computeCrmStageCounts<T extends { pipeline_stage?: string | null; role?: string }>(
  list: T[],
): StageCounts {
  const stageCounts: Record<string, number> = {};
  let parentCount = 0;
  let studentCount = 0;
  list.forEach(c => {
    const s = c.pipeline_stage || 'prospect';
    stageCounts[s] = (stageCounts[s] || 0) + 1;
    if (c.role === 'parent') parentCount++;
    if (c.role === 'student') studentCount++;
  });
  return {
    total: list.length,
    parents: parentCount,
    students: studentCount,
    active: stageCounts['active'] || 0,
    prospect: stageCounts['prospect'] || 0,
    at_risk: stageCounts['at_risk'] || 0,
    won: stageCounts['won'] || 0,
    churned: stageCounts['churned'] || 0,
  };
}

export function contactMatchesStage(
  pipelineStage: string | null | undefined,
  filter: CrmPipelineStage | 'all',
): boolean {
  if (filter === 'all') return true;
  const normalized = pipelineStage || 'prospect';
  return normalized === filter || (!pipelineStage && filter === 'prospect');
}
