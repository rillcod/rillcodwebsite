'use client';

import { classTimes, type SmallGroup } from '@/lib/special-programs/small-group';

/** Office settings for a programme taught to a small group. Every box can stay empty. */
export function SmallGroupFields({ group, onChange, labelCls, fieldCls }: {
  group: SmallGroup;
  onChange: (group: SmallGroup) => void;
  labelCls: string;
  fieldCls: string;
}) {
  const put = (part: Partial<SmallGroup>) => onChange({ ...group, ...part });
  const number = (key: 'places' | 'hours' | 'family_fee' | 'early_fee' | 'abroad_fee' | 'abroad_usd', label: string) => (
    <label className={labelCls}>
      {label}
      <input type="number" min={0} step={key === 'hours' ? 0.5 : 1} value={group[key] ?? ''} onChange={(e) => put({ [key]: Number(e.target.value) > 0 ? Number(e.target.value) : undefined })} className={fieldCls} />
    </label>
  );
  const times = classTimes(group);
  return (
    <details className="rounded-xl border border-border px-4" open={Boolean(group.places || group.days)}>
      <summary className="flex min-h-12 cursor-pointer items-center text-sm font-semibold text-foreground">Small group: places, class times and family prices</summary>
      <div className="space-y-3 pb-4">
        <div className="grid grid-cols-2 gap-3">
          {number('places', 'Places in the group')}
          <label className="flex min-h-12 items-center gap-2 self-end text-sm font-semibold text-foreground">
            <input type="checkbox" checked={Boolean(group.online_only)} onChange={(e) => put({ online_only: e.target.checked || undefined })} className="h-5 w-5 accent-primary" />
            Online only
          </label>
        </div>
        <p className="text-xs text-muted-foreground">When the places are gone, the page takes a waiting list and no money. If you add a learner by hand, lower the number by one.</p>
        <label className={labelCls}>
          Class days
          <input value={group.days ?? ''} placeholder="Saturdays" onChange={(e) => put({ days: e.target.value || undefined })} className={fieldCls} />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className={labelCls}>
            Starts at (Nigerian time)
            <input type="time" value={group.start_time ?? ''} onChange={(e) => put({ start_time: e.target.value || undefined })} className={fieldCls} />
          </label>
          {number('hours', 'Hours each class')}
        </div>
        <label className={labelCls}>
          What a learner needs
          <input value={group.needs ?? ''} placeholder="A laptop, internet and earphones" onChange={(e) => put({ needs: e.target.value || undefined })} className={fieldCls} />
        </label>
        {times && <p className="text-sm text-foreground">Families read: <strong>{times}</strong></p>}
        <div className="grid grid-cols-2 gap-3">
          {number('early_fee', 'Early price (₦)')}
          <label className={labelCls}>
            Last day of the early price
            <input type="date" value={group.early_until ?? ''} onChange={(e) => put({ early_until: e.target.value || undefined })} className={fieldCls} />
          </label>
          {number('abroad_fee', 'Outside Nigeria (₦ charged)')}
          {number('abroad_usd', 'Shown to them as ($)')}
        </div>
        {number('family_fee', 'Family price (₦)')}
        <p className="text-xs text-muted-foreground">The family price is for a brother or sister, and for a child we teach at a partner school. The form checks this by the parent&apos;s phone and email. A family gets one lower price, never two.</p>
      </div>
    </details>
  );
}
