'use client';

import { useState } from 'react';
import { useOfficeReload } from './OfficeContext';

type Metrics = {
  casesOpened: number;
  casesResolved: number;
  activeCases: number;
  unassignedCases: number;
  slaPercent: number;
  averageResolutionHours: number;
  deliverySuccessPercent: number;
  deliveryFailures: number;
  satisfactionAverage: number | null;
  satisfactionResponses: number;
  helpfulOutcomes: number;
  restrictedOpen: number;
  marketing: { sent: number; viewed: number; converted: number; suppressed: number };
};

type Props = { embedded?: boolean };

export function OperationsPerformancePanel({ embedded = false }: Props) {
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
      .catch((err) => {
        setError(err.message || 'The office results could not be loaded.');
      });
  };
  useOfficeReload(['cases', 'feedback', 'health', 'settings', 'desk', 'newsletters'], load);

  const cards = metrics
    ? [
        ['Requests received', metrics.casesOpened],
        ['Requests solved', metrics.casesResolved],
        ['Still open', metrics.activeCases],
        ['No staff owner', metrics.unassignedCases],
        ['Answered on time', `${metrics.slaPercent}%`],
        ['Average time to solve', `${metrics.averageResolutionHours} hours`],
        ['Messages delivered', `${metrics.deliverySuccessPercent}%`],
        ['Messages that failed', metrics.deliveryFailures],
        ['Customer satisfaction', metrics.satisfactionAverage ? `${metrics.satisfactionAverage}/5` : 'No answers yet'],
        ['Families who answered', metrics.satisfactionResponses],
        ['Said it helped', metrics.helpfulOutcomes],
        ['Private matters open', metrics.restrictedOpen],
      ]
    : [];

  return (
    <div className="space-y-6">
      {!embedded ? (
        <header>
          <p className="text-xs font-black uppercase tracking-widest text-primary">Administration</p>
          <h1 className="text-2xl font-black">Office performance</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Thirty-day proof of speed, delivery, safety, marketing restraint, and customer value.
          </p>
        </header>
      ) : (
        <p className="text-sm text-muted-foreground">
          The last 30 days. A message counts as delivered once the email or WhatsApp service accepts it.
        </p>
      )}
      {error ? <p className="rounded-xl bg-rose-500/10 p-4 text-rose-600 dark:text-rose-400">{error}</p> : null}
      <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
        {cards.map(([label, value]) => (
          <div key={String(label)} className="rounded-2xl border border-border bg-card p-4 sm:p-5">
            <p className="text-xs font-bold uppercase text-muted-foreground">{label}</p>
            <p className="mt-1 text-2xl font-bold tabular-nums sm:text-3xl">{value}</p>
          </div>
        ))}
      </div>
      {metrics ? (
        <>
          <section className="rounded-2xl border border-border bg-card p-4 sm:p-5">
            <h2 className="font-black">Marketing</h2>
            <div className="mt-4 grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
              {Object.entries(metrics.marketing).map(([key, value]) => (
                <div key={key} className="rounded-xl bg-muted p-4">
                  <p className="text-sm font-medium">{({ sent: 'Sent', viewed: 'Opened', converted: 'Joined', suppressed: 'Not sent (no permission)' } as Record<string, string>)[key] ?? key}</p>
                  <p className="mt-1 text-2xl font-black">{value}</p>
                </div>
              ))}
            </div>
          </section>
          <section className="rounded-2xl border border-border bg-card p-4 sm:p-5">
            <h2 className="font-black">Messages by channel</h2>
            <div className="mt-3 flex flex-wrap gap-2">
              {channels.map(([channel, count]) => (
                <span key={channel} className="rounded-full bg-muted px-3 py-2 text-sm font-bold">
                  {({ email: 'Email', whatsapp: 'WhatsApp', in_app: 'In the app', push: 'Phone notification' } as Record<string, string>)[channel] ?? channel}: {count}
                </span>
              ))}
            </div>
          </section>
        </>
      ) : error ? (
        <button type="button" onClick={() => void load()} className="min-h-11 rounded-xl border border-border px-4 text-sm font-semibold">Try again</button>
      ) : (
        <p className="text-sm text-muted-foreground">Loading office results…</p>
      )}
    </div>
  );
}
