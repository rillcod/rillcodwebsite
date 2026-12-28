'use client';

import { useState } from 'react';
import { PLAIN_BUTTON } from '@/components/people/PeopleList';
import { useOfficeOptional, useOfficeReload } from './OfficeContext';

type Metrics = {
  casesOpened: number; casesResolved: number; activeCases: number; unassignedCases: number;
  slaPercent: number; averageResolutionHours: number; deliverySuccessPercent: number; deliveryFailures: number;
  satisfactionAverage: number | null; satisfactionResponses: number; helpfulOutcomes: number; restrictedOpen: number;
  marketing: { sent: number; viewed: number; converted: number; suppressed: number };
};
const TONE = {
  green: 'border-emerald-500/40 bg-emerald-500/10', amber: 'border-amber-500/40 bg-amber-500/10',
  rose: 'border-rose-500/40 bg-rose-500/10', blue: 'border-sky-500/40 bg-sky-500/10',
};
const howLong = (hours: number) => (hours < 1 ? 'under an hour' : hours < 48 ? `${Math.round(hours)} hours` : `${Math.round(hours / 24)} days`);

/** The last 30 days in four answers, with the smaller figures listed under them. */
export function OperationsPerformancePanel({ embedded = false }: { embedded?: boolean }) {
  const office = useOfficeOptional();
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [channels, setChannels] = useState<Array<[string, number]>>([]);
  const [error, setError] = useState('');

  const load = () => {
    setError('');
    return fetch('/api/admin/operations-performance', { cache: 'no-store' })
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json.error);
        setMetrics(json.metrics);
        setChannels(json.channelBreakdown || []);
      })
      .catch((err) => setError(err.message || 'The office results could not be loaded.'));
  };
  useOfficeReload(['cases', 'feedback', 'health', 'settings', 'desk', 'newsletters'], load);

  if (error) return <div role="alert" className="flex flex-wrap items-center gap-3 rounded-2xl border border-rose-500/40 bg-rose-500/10 p-4 text-sm text-foreground">{error}<button type="button" onClick={() => void load()} className={PLAIN_BUTTON}>Try again</button></div>;
  if (!metrics) return <p className="text-sm text-muted-foreground">Loading…</p>;

  const sent = channels.reduce((sum, [, count]) => sum + count, 0);
  const cards: Array<{ big: string | number; label: string; tone: keyof typeof TONE; open?: () => void }> = [
    { big: metrics.activeCases, label: metrics.unassignedCases ? `Requests still open. ${metrics.unassignedCases} with nobody` : 'Requests still open', tone: metrics.unassignedCases ? 'rose' : metrics.activeCases ? 'amber' : 'green', open: office ? () => office.setWorkspace('cases') : undefined },
    { big: metrics.casesResolved, label: `Requests solved, of ${metrics.casesOpened}`, tone: 'green' },
    { big: sent ? `${metrics.deliverySuccessPercent}%` : '–', label: sent ? `Messages went out. ${metrics.deliveryFailures} failed` : 'No messages yet', tone: metrics.deliveryFailures ? 'amber' : 'blue' },
    { big: metrics.satisfactionAverage ? `${metrics.satisfactionAverage} of 5` : '–', label: metrics.satisfactionResponses ? `Families say, from ${metrics.satisfactionResponses} ${metrics.satisfactionResponses === 1 ? 'answer' : 'answers'}` : 'No family has scored us yet', tone: 'blue' },
  ];
  const rows: Array<[string, string | number]> = [
    ...(metrics.casesOpened ? [['First answer on time', `${metrics.slaPercent}%`] as [string, string]] : []),
    ...(metrics.casesResolved ? [['Usual time to solve', howLong(metrics.averageResolutionHours)] as [string, string]] : []),
    ['Families who said it helped', metrics.helpfulOutcomes],
    ['Private matters open', metrics.restrictedOpen],
    ...channels.map(([channel, count]) => [({ email: 'Messages by email', whatsapp: 'Messages by WhatsApp', in_app: 'Messages in the app', push: 'Phone notifications' } as Record<string, string>)[channel] ?? channel, count] as [string, number]),
    ['Programme messages sent', metrics.marketing.sent],
    ['Programme messages opened', metrics.marketing.viewed],
    ['Joined after a programme message', metrics.marketing.converted],
    ['Not sent, no permission', metrics.marketing.suppressed],
  ];

  return (
    <div className="space-y-4">
      {!embedded && <h1 className="text-xl font-bold text-foreground">Office results</h1>}
      <p className="text-sm text-muted-foreground">The last 30 days</p>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {cards.map((card) => {
          const inside = <><span className="block text-2xl font-bold tabular-nums text-foreground sm:text-3xl">{card.big}</span><span className="mt-1 block text-sm text-foreground">{card.label}</span></>;
          const look = `rounded-2xl border p-4 text-left ${TONE[card.tone]}`;
          return card.open ? <button key={card.label} type="button" onClick={card.open} className={look}>{inside}</button> : <div key={card.label} className={look}>{inside}</div>;
        })}
      </div>
      <dl className="divide-y divide-border rounded-2xl border border-border bg-card">
        {rows.map(([label, value]) => <div key={label} className="flex items-center justify-between gap-3 px-4 py-3 text-sm text-foreground"><dt>{label}</dt><dd className="shrink-0 font-bold tabular-nums">{value}</dd></div>)}
      </dl>
    </div>
  );
}
