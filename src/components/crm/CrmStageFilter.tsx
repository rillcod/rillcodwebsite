'use client';

import { CRM_PIPELINE_STAGE_META, type CrmPipelineStage } from '@/lib/crm/stages';

type StageCounts = Partial<Record<CrmPipelineStage | 'all', number>>;

type Props = {
  value: CrmPipelineStage | 'all';
  onChange: (stage: CrmPipelineStage | 'all') => void;
  counts?: StageCounts;
  totalCount?: number;
  className?: string;
};

export function CrmStageFilter({ value, onChange, counts, totalCount, className = '' }: Props) {
  const stages: (CrmPipelineStage | 'all')[] = ['all', ...CRM_PIPELINE_STAGE_META.map(s => s.value)];

  return (
    <div className={`flex gap-1.5 overflow-x-auto scrollbar-hide md:flex-wrap ${className}`}>
      {stages.map(s => {
        const meta = CRM_PIPELINE_STAGE_META.find(p => p.value === s);
        const count =
          s === 'all'
            ? (totalCount ?? counts?.all ?? 0)
            : (counts?.[s] ?? 0);
        const active = value === s;
        return (
          <button
            key={s}
            type="button"
            onClick={() => onChange(s)}
            className={`min-h-10 shrink-0 touch-manipulation px-3 rounded-full text-xs font-semibold border transition-colors ${
              active
                ? (meta?.color || 'bg-muted text-foreground border-border')
                : 'bg-transparent text-muted-foreground border-border hover:border-muted-foreground/60'
            }`}
          >
            {s === 'all' ? 'All' : meta?.label} {count}
          </button>
        );
      })}
    </div>
  );
}
