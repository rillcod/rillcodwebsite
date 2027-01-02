'use client';

import { brandContact } from '@/config/brand';
import { HELP_DAYS, HELP_WHERE, readHelp, sayHelp, type HelpHour } from '@/lib/special-programs/help-hour';
import { classTimes, feeFor, hasAbroadPrice, sayFee, type SmallGroup } from '@/lib/special-programs/small-group';

/** What one price comes to in the other countries, so the office sees it before families do. */
export function AbroadPreview({ group, fee }: { group: SmallGroup; fee: number }) {
  if (!fee || !hasAbroadPrice(group)) return null;
  return (
    <p className="text-sm text-muted-foreground">
      UK <strong className="text-foreground">{sayFee(group, fee, 'uk')}</strong> (₦{feeFor(group, fee, 'uk').toLocaleString('en-NG')}), others <strong className="text-foreground">{sayFee(group, fee, 'abroad')}</strong> (₦{feeFor(group, fee, 'abroad').toLocaleString('en-NG')})
    </p>
  );
}

/** Office settings for a programme taught to a small group. Every box can stay empty. */
export function SmallGroupFields({ group, fee, onChange, labelCls, fieldCls }: {
  group: SmallGroup;
  /** The price in Nigeria, to show what the others come to. */
  fee: number;
  onChange: (group: SmallGroup) => void;
  labelCls: string;
  fieldCls: string;
}) {
  const put = (part: Partial<SmallGroup>) => onChange({ ...group, ...part });
  const number = (key: 'places' | 'hours' | 'family_fee' | 'early_fee', label: string) => (
    <label className={labelCls}>
      {label}
      <input type="number" min={0} step={key === 'hours' ? 0.5 : 1} value={group[key] ?? ''} onChange={(e) => put({ [key]: Number(e.target.value) > 0 ? Number(e.target.value) : undefined })} className={fieldCls} />
    </label>
  );
  const abroad = (place: 'uk' | 'abroad', part: 'times' | 'rate', label: string) => (
    <label className={labelCls}>
      {label}
      <input type="number" min={0} step={part === 'times' ? 0.05 : 1} value={group.abroad?.[place]?.[part] || ''} className={fieldCls}
        onChange={(e) => put({ abroad: { ...group.abroad, [place]: { times: 0, rate: 0, ...group.abroad?.[place], [part]: Number(e.target.value) || 0 } } })} />
    </label>
  );
  const times = classTimes(group);
  const putHelp = (part: Partial<HelpHour>) => { const help = { hours: 1, where: 'whatsapp' as const, ...group.help, ...part }; put({ help: help.day || help.start ? help : undefined }); };
  const help = readHelp(group.help);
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
        <p className="pt-1 text-sm font-semibold text-foreground">Help between classes</p>
        <div className="grid grid-cols-2 gap-3">
          <label className={labelCls}>
            Every
            <select value={group.help?.day ?? ''} onChange={(e) => putHelp({ day: e.target.value || undefined })} className={fieldCls}>
              <option value="">Office time only</option>
              {HELP_DAYS.map((d) => <option key={d}>{d}</option>)}
            </select>
          </label>
          <label className={labelCls}>
            Starts at (Nigerian time)
            <input type="time" value={group.help?.start ?? ''} onChange={(e) => putHelp({ start: e.target.value || undefined })} className={fieldCls} />
          </label>
          <label className={labelCls}>
            Hours
            <input type="number" min={0.5} max={4} step={0.5} value={group.help?.hours ?? ''} onChange={(e) => putHelp({ hours: Number(e.target.value) > 0 ? Number(e.target.value) : undefined })} className={fieldCls} />
          </label>
          <label className={labelCls}>
            Where
            <select value={group.help?.where ?? 'whatsapp'} onChange={(e) => putHelp({ where: e.target.value as HelpHour['where'] })} className={fieldCls}>
              <option value="whatsapp">WhatsApp</option>
              <option value="app">In the app</option>
            </select>
          </label>
        </div>
        <p className="text-sm text-foreground">{help ? <>Families read: <strong>{sayHelp(help)}, {HELP_WHERE[help.where]}</strong>. Learners get a reminder in the app when it starts.</> : <>Families read: <strong>{brandContact.hours}, Nigerian time, on WhatsApp</strong>. That is the office time in Settings. Choose a day and a time only if a teacher will also be there then.</>}</p>
        <div className="grid grid-cols-2 gap-3">
          {number('early_fee', 'Early price (₦)')}
          <label className={labelCls}>
            Last day of the early price
            <input type="date" value={group.early_until ?? ''} onChange={(e) => put({ early_until: e.target.value || undefined })} className={fieldCls} />
          </label>
        </div>
        <p className="pt-1 text-sm font-semibold text-foreground">Families in other countries</p>
        <div className="grid grid-cols-2 gap-3">
          {abroad('uk', 'times', 'UK: times the price here')}
          {abroad('uk', 'rate', 'Naira in £1')}
          {abroad('abroad', 'times', 'Others: times the price here')}
          {abroad('abroad', 'rate', 'Naira in $1')}
        </div>
        <AbroadPreview group={group} fee={fee} />
        <p className="text-xs text-muted-foreground">You set the price in Nigeria and these follow. They pay by card in naira. Change the two rates when the naira moves, so what they read stays right.</p>
        {number('family_fee', 'Family price (₦)')}
        <label className="flex min-h-12 items-center gap-2 text-sm font-semibold text-foreground">
          <input type="checkbox" checked={Boolean(group.pay_monthly)} onChange={(e) => put({ pay_monthly: e.target.checked || undefined })} className="h-5 w-5 accent-primary" />
          Families can pay by the month
        </label>
        <p className="text-xs text-muted-foreground">They pay the deposit now and the rest next month, always at the full price. The early and family prices are for paying the whole term at once.</p>
        <p className="text-xs text-muted-foreground">The family price is for a brother or sister, and for a child we teach at a partner school. The form checks this by the parent&apos;s phone and email. A family gets one lower price, never two.</p>
      </div>
    </details>
  );
}
