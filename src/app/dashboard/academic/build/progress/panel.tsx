'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ProgressBar } from '@/components/curriculum/ProgressBar';
import { saveTaught } from '@/components/curriculum/TermSchemeView';
import { learnerReportHref } from '@/components/reports/LearnerReportFlowStrip';
import { factsLine, nextStep, totals, type ClassProgressRow, type NextStep } from '@/lib/academic/class-progress';
import { buildSchemeHref } from '@/lib/curriculum/href';
import { printHtml } from '@/lib/print/print-document';

interface Payload { termLabel: string; termOver: boolean; canEdit: boolean; rows: ClassProgressRow[] }

const FIRST = 12;
const MAIN = 'inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-primary px-4 text-center text-sm font-bold text-primary-foreground hover:opacity-90 disabled:opacity-50 sm:w-auto';
const LINK = 'inline-flex min-h-11 items-center text-sm font-semibold text-primary hover:underline';
const esc = (value: unknown) => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function stepHref(row: ClassProgressRow, step: NonNullable<NextStep>): string {
  if (step.kind === 'mark') return `/dashboard/grades?class_id=${row.classId}`;
  if (step.kind === 'write' || step.kind === 'publish') return learnerReportHref(step.kind, { classId: row.classId, schoolId: row.schoolId, from: 'class' });
  return `/dashboard/classes/${row.classId}?operation=${step.kind === 'learners' ? 'roster&add=1' : 'teaching'}`;
}

function sheet({ termLabel }: Payload, rows: ClassProgressRow[]): string {
  return `<!doctype html><html><head><meta charset="utf-8"><title>Class progress</title><style>
@page{size:A4;margin:14mm}body{font:11pt system-ui,sans-serif;color:#111}h1{font-size:16pt;margin:0 0 2mm}table{width:100%;border-collapse:collapse;margin-top:5mm}
th,td{border:1px solid #999;padding:2mm;text-align:left;vertical-align:top}tr{break-inside:avoid}thead{display:table-header-group}</style></head><body>
<h1>Class progress</h1><div>${esc(termLabel)}</div><table><thead><tr><th>Class</th><th>School</th><th>Weeks taught</th><th>Registers</th><th>Work marked</th><th>Results out</th></tr></thead><tbody>
${rows.map((row) => `<tr><td>${esc(row.className)}</td><td>${esc(row.schoolName)}</td><td>${row.progress ? `${row.progress.taught} of ${row.progress.total}` : 'No topics yet'}</td><td>${row.facts.registers}</td><td>${row.facts.marked}</td><td>${row.facts.published} of ${row.facts.learners}</td></tr>`).join('')}
</tbody></table></body></html>`;
}

/** Where every class has reached this term, and the one thing to do next for each. */
export default function ClassProgressPanel(_: { embedded?: boolean } = {}) {
  const [data, setData] = useState<Payload | null>(null);
  const [problem, setProblem] = useState('');
  const [school, setSchool] = useState('');
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState('');
  const [failed, setFailed] = useState<{ id: string; words: string } | null>(null);

  const load = useCallback(async () => {
    setProblem('');
    try {
      const res = await fetch('/api/curricula/progress', { cache: 'no-store' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.data) throw new Error(json.error || 'Class progress could not be loaded.');
      setData(json.data);
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : 'Check your internet and try again.');
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const rows = useMemo(() => data?.rows ?? [], [data]);
  const schools = useMemo(() => [...new Map(rows.map((row) => [row.schoolId, row.schoolName]))].sort((a, b) => a[1].localeCompare(b[1])), [rows]);
  const here = useMemo(() => (school ? rows.filter((row) => row.schoolId === school) : rows), [rows, school]);
  const sum = totals(here);

  const confirm = async (row: ClassProgressRow, weeks: number[]) => {
    if (!row.id) return;
    setBusy(row.id);
    setFailed(null);
    const words = await saveTaught(row.classId, row.id, weeks, row.progress?.sessions ?? 1, true);
    if (words) setFailed({ id: row.id, words });
    else await load();
    setBusy('');
  };

  if (!data) {
    return problem
      ? <div role="alert" className="p-6 text-sm">{problem} <button type="button" onClick={() => void load()} className={LINK}>Try again</button></div>
      : <p role="status" className="p-6 text-sm text-muted-foreground">Loading class progress…</p>;
  }
  if (!rows.length) return <p className="p-6 text-sm text-muted-foreground">You have no open classes this term.</p>;
  const shown = all ? here : here.slice(0, FIRST);

  return (
    <div className="space-y-4 p-3 sm:p-5">
      <div className="space-y-3 rounded-2xl border border-border bg-card p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="text-lg font-bold">{data.termLabel}</h2>
            <p className="text-sm text-muted-foreground">{here.length} {here.length === 1 ? 'class' : 'classes'}. {sum.taught} of {sum.total} weeks marked as taught.</p>
          </div>
          <div className="flex items-center gap-4">
            {schools.length > 1 && (
              <select aria-label="School" value={school} onChange={(event) => { setSchool(event.target.value); setAll(false); }} className="min-h-11 min-w-0 flex-1 rounded-xl border border-border bg-background px-3 text-base sm:text-sm">
                <option value="">All schools</option>
                {schools.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              </select>
            )}
            <button type="button" onClick={() => void printHtml(sheet(data, here))} className={LINK}>Print</button>
          </div>
        </div>
        <ProgressBar percent={sum.percent} label="All classes on this page" />
      </div>
      {problem && <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">{problem}</p>}

      <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
        {shown.map((row) => {
          const key = row.id ?? row.classId;
          const step = data.canEdit ? nextStep(row, data.termOver) : null;
          return (
            <li key={key} className="space-y-2 p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <h3 className="break-words font-bold">{row.className}</h3>
                  <p className="break-words text-sm text-muted-foreground">{[row.courseTitle, schools.length > 1 && row.schoolName, row.teacher].filter(Boolean).join(' · ')}</p>
                </div>
                {step?.kind === 'confirm' && row.id && <button type="button" disabled={Boolean(busy)} onClick={() => void confirm(row, step.weeks)} className={MAIN}>{busy === row.id ? 'Saving…' : step.words}</button>}
                {step && step.kind !== 'confirm' && <Link href={stepHref(row, step)} className={MAIN}>{step.words}</Link>}
              </div>
              {row.progress ? (
                <>
                  <p className="text-sm font-semibold">{row.progress.taught} of {row.progress.total} weeks taught</p>
                  <ProgressBar percent={row.progress.percent} label={`${row.className}, weeks taught`} />
                </>
              ) : <p className="text-sm font-semibold">{row.coverage.words}</p>}
              <p className="text-sm text-muted-foreground">{factsLine(row.facts)}</p>
              {failed?.id === key && <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">{failed.words}</p>}
              {row.id && <Link href={buildSchemeHref({ schoolId: row.schoolId, classId: row.classId, planId: row.id })} className={LINK}>{step?.kind === 'confirm' ? 'Only some were taught' : 'See the weeks'}</Link>}
            </li>
          );
        })}
      </ul>
      {here.length > FIRST && <button type="button" onClick={() => setAll((on) => !on)} className={LINK}>{all ? 'Show fewer' : `Show all ${here.length} classes`}</button>}
    </div>
  );
}
