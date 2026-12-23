'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useAuth } from '@/contexts/auth-context';
import { learnerReportHref } from '@/components/reports/LearnerReportFlowStrip';
import type { ClassEvidence } from '@/lib/reports/class-evidence';
import { openOfficialOfficePrintable } from '@/lib/reports/office-printables';

type Pending = { id: string; full_name: string | null; className: string | null; classId?: string | null; school_name: string | null; drafted: boolean };
type Coverage = { termLabel: string; periodLabel?: string; total: number; withReport: number; pendingCount: number; pending: Pending[]; classes?: ClassEvidence[] | null };

/**
 * Report-coverage summary for admins / teachers / schools: how many students have a PUBLISHED
 * progress report THIS term and exactly who is still pending — so a school sees the gap and who
 * to attend to without opening every class. Teachers/admins can jump straight to the builder;
 * everyone can export the pending list.
 */
export default function ReportCoverageWidget() {
  const { profile } = useAuth();
  const [cov, setCov] = useState<Coverage | null>(null);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [allClasses, setAllClasses] = useState(false);
  const canBuild = profile?.role === 'admin' || profile?.role === 'teacher';

  useEffect(() => {
    let cancelled = false;
    fetch('/api/reports/coverage', { cache: 'no-store' })
      .then(r => r.json())
      .then(j => { if (!cancelled && !j.error) setCov(j); })
      .catch(() => {})
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  if (loading) return <div className="bg-card border border-border rounded-2xl h-28 animate-pulse" />;
  if (!cov || cov.total === 0) return null;

  const pct = cov.total ? Math.round((cov.withReport / cov.total) * 100) : 0;
  const allDone = cov.pendingCount === 0;

  const exportPendingPdf = () => {
    const esc = (v: unknown) =>
      String(v ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
    const rowsHtml = cov.pending
      .map((p, idx) => `
        <tr>
          <td style="text-align:center;font-weight:800;color:#64748b;">${idx + 1}</td>
          <td style="font-weight:800;color:#0f172a;">${esc(p.full_name || '—')}</td>
          <td>${esc(p.className || 'Unassigned')}</td>
          <td>${esc(p.school_name || '—')}</td>
          <td style="text-align:center;">
            <span style="padding:2px 7px;border-radius:4px;font-weight:800;font-size:8.5px;background:${p.drafted ? '#fef3c7' : '#fee2e2'};color:${p.drafted ? '#b45309' : '#b91c1c'};">
              ${p.drafted ? 'DRAFT (UNPUBLISHED)' : 'NO REPORT'}
            </span>
          </td>
        </tr>`)
      .join('');

    openOfficialOfficePrintable({
      title: 'Pending Progress Reports Action Sheet',
      subtitle: `Academic Report Coverage & Follow-up Registry — ${[cov.periodLabel, cov.termLabel].filter(Boolean).join(' · ')}`,
      docCodePrefix: 'RC-PENDING',
      orientation: 'portrait',
      schoolName: profile?.school_name || 'Partner Schools Overview',
      kpis: [
        { label: 'Total Enrolled', value: cov.total, sub: 'Active learners' },
        { label: 'Published Reports', value: cov.withReport, sub: `${pct}% complete`, tone: 'emerald' },
        { label: 'Pending / Action', value: cov.pendingCount, sub: 'Drafted or missing', tone: 'rose' },
      ],
      headers: [
        { label: '#', align: 'center', width: '34px' },
        { label: 'Student Name' },
        { label: 'Class / Section', width: '150px' },
        { label: 'School', width: '150px' },
        { label: 'Status', align: 'center', width: '130px' },
      ],
      rowsHtml,
    });
  };

  // group pending by class for the drill-down
  const byClass: Record<string, Pending[]> = {};
  for (const p of cov.pending) (byClass[p.className ?? 'Unassigned'] ??= []).push(p);

  return (
    <div className="bg-card/90 backdrop-blur-2xl border border-border/80 rounded-3xl p-6 sm:p-8 shadow-xl relative overflow-hidden">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Write this term</span>
            <span className="text-[10px] font-black uppercase tracking-widest text-primary">
              {[cov.periodLabel, cov.termLabel].filter(Boolean).join(' · ')}
            </span>
          </div>
          <p className="mt-1 text-2xl font-black text-foreground">
            {cov.withReport}<span className="text-muted-foreground">/{cov.total}</span>
            <span className={`ml-2 text-sm font-black ${allDone ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
              {allDone ? 'all published ✓' : `${cov.pendingCount} pending`}
            </span>
          </p>
        </div>
        <div className="flex items-center gap-2">
          {!allDone && (
            <button onClick={() => setOpen(o => !o)} className="rounded-xl border border-border bg-background px-3 py-2 text-xs font-black text-foreground hover:border-primary/50">
              {open ? 'Hide' : 'Show'} pending
            </button>
          )}
          {!allDone && (
            <button onClick={exportPendingPdf} className="rounded-xl border border-primary/30 bg-primary/10 px-3 py-2 text-xs font-black text-primary hover:bg-primary/20">
              Print / Save PDF
            </button>
          )}
        </div>
      </div>

      {/* coverage bar */}
      <div className="mt-3 h-2 w-full rounded-full bg-muted overflow-hidden">
        <div className={`h-full rounded-full ${allDone ? 'bg-emerald-500' : 'bg-amber-500'}`} style={{ width: `${pct}%` }} />
      </div>

      {cov.classes && cov.classes.length > 0 && (
        <section className="mt-6 border-t border-border pt-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-bold text-foreground">What each class can show this term</h2>
              <p className="text-sm text-muted-foreground">These records feed the School Performance Report. Classes with the most missing come first.</p>
            </div>
            <Link href="/dashboard/school-reports" className="inline-flex min-h-11 items-center rounded-xl border border-border bg-background px-4 text-sm font-semibold text-foreground hover:bg-muted">School Performance Report</Link>
          </div>
          <ul className="mt-3 divide-y divide-border">
            {(allClasses ? cov.classes : cov.classes.slice(0, 5)).map((row) => (
              <li key={row.classId} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                <div className="min-w-0">
                  <p className="break-words text-sm font-semibold text-foreground">{row.className}</p>
                  <p className="text-sm text-muted-foreground">
                    {row.weeksTaught} {row.weeksTaught === 1 ? 'week' : 'weeks'} taught, {row.registers} {row.registers === 1 ? 'register' : 'registers'} taken, {row.reports} of {row.learners} reports out
                  </p>
                </div>
                {!row.next ? <span className="shrink-0 text-sm font-semibold text-emerald-800 dark:text-emerald-300">All in place</span>
                  : canBuild && <Link href={row.next.href} className="inline-flex min-h-11 shrink-0 items-center rounded-lg text-sm font-semibold text-primary">{row.next.text}</Link>}
              </li>
            ))}
          </ul>
          {cov.classes.length > 5 && (
            <button type="button" onClick={() => setAllClasses((on) => !on)} className="min-h-11 text-sm font-semibold text-primary">
              {allClasses ? 'Show fewer' : `Show all ${cov.classes.length} classes`}
            </button>
          )}
        </section>
      )}

      {open && !allDone && (
        <div className="mt-4 max-h-72 overflow-y-auto space-y-3 pr-1">
          {Object.entries(byClass).sort((a, b) => a[0].localeCompare(b[0])).map(([cls, kids]) => (
            <div key={cls}>
              <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground mb-1">{cls} · {kids.length}</p>
              <div className="grid gap-1.5 sm:grid-cols-2">
                {kids.map(p => (
                  <div key={p.id} className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background px-3 py-2">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-bold text-foreground">{p.full_name}</span>
                      {p.drafted && <span className="text-[10px] font-black uppercase tracking-wide text-amber-600 dark:text-amber-400">Draft — not published</span>}
                    </span>
                    {canBuild && (
                      <Link href={learnerReportHref('write', {
                        studentId: p.id,
                        classId: p.classId,
                        term: cov.termLabel,
                        period: cov.periodLabel,
                      })} className="flex-shrink-0 rounded-lg border border-primary/30 bg-primary/10 px-2.5 py-1.5 text-[10px] font-black uppercase tracking-wide text-primary hover:bg-primary/20">
                        Write
                      </Link>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
