'use client';

import { useState, type ReactNode } from 'react';
import { ArrowPathIcon, CheckCircleIcon, ExclamationTriangleIcon, SparklesIcon } from '@/lib/icons';
import { count, releaseHeadline, type ReleaseTermRow } from '@/lib/curriculum/release-plan';
import type { ReleaseOverview } from '@/lib/server/release-overview';

export interface QualityIssue { code: string; location: string; message: string; action: string; dimension: string; severity: 'must_fix' | 'improvement' }
export interface QualityReport {
  readiness: 'ready' | 'needs_attention' | 'not_ready';
  score: number;
  heading: string;
  summary: string;
  mustFix: QualityIssue[];
  improvements: QualityIssue[];
  dimensions: Record<string, { score: number; issueCount: number }>;
}

const DIMENSIONS: Record<string, string> = {
  academic_foundation: 'Academic foundation', structure: 'Terms and weeks', learning_sequence: 'Order of learning',
  teacher_usability: 'Easy for teachers', assessment: 'Checking what was learnt', human_clarity: 'Clear language',
};
function stateOf(row: ReleaseTermRow): { words: string; tone: string } {
  const quiet = 'text-muted-foreground';
  const attention = 'text-amber-700 dark:text-amber-300';
  switch (row.state) {
    case 'same': return { words: 'Schools have it', tone: 'text-emerald-700 dark:text-emerald-300' };
    case 'unwritten': return { words: 'Not written yet', tone: quiet };
    case 'missing': return { words: 'Missing from the main curriculum', tone: 'text-rose-700 dark:text-rose-300' };
    case 'new': return row.past ? { words: 'Never released', tone: quiet } : { words: 'New, not released', tone: attention };
    default: {
      const words = row.topics.length ? `${count(row.topics.length, 'topic')} changed` : `${count(row.details, 'week')} improved`;
      return { words, tone: row.past ? quiet : attention };
    }
  }
}

type OpenTopics = (place: { year?: number; term?: number }) => void;

function TermRow({ row, onOpenTopics }: { row: ReleaseTermRow; onOpenTopics: OpenTopics }) {
  const state = stateOf(row);
  const head = (
    <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
      <span className="text-sm font-black text-foreground">{row.label} <span className="font-medium text-muted-foreground">{row.written ? count(row.written, 'week') : ''}</span></span>
      <span className={`text-xs font-bold ${state.tone}`}>{state.words}</span>
    </span>
  );
  if (row.state === 'unwritten' || row.state === 'missing') {
    return (
      <li className="flex min-h-12 items-center gap-3 px-4 py-2.5">
        {head}
        <button type="button" onClick={() => onOpenTopics({ year: row.year, term: row.term })} className="min-h-11 shrink-0 text-sm font-bold text-primary hover:underline">Write it</button>
      </li>
    );
  }
  if (!row.topics.length || row.state === 'new') return <li className="flex min-h-12 items-center px-4 py-2.5">{head}</li>;
  return (
    <li>
      <details className="group">
        <summary className="flex min-h-12 cursor-pointer list-none items-center gap-3 px-4 py-2.5 [&::-webkit-details-marker]:hidden">
          {head}
          <span className="shrink-0 text-xs font-black text-primary group-open:hidden">See</span>
          <span className="hidden shrink-0 text-xs font-black text-primary group-open:inline">Hide</span>
        </summary>
        {row.past && <p className="px-4 pb-1 text-xs text-muted-foreground">Classes keep the topics they started this term with.</p>}
        <ul className="space-y-1.5 px-4 pb-3 text-xs leading-5">
          {row.topics.map((topic) => (
            <li key={topic.week} className="break-words">
              <span className="font-black text-foreground">Week {topic.week}: {topic.now || 'taken out'}</span>
              {topic.was && <span className="text-muted-foreground"> (schools have: {topic.was})</span>}
            </li>
          ))}
        </ul>
      </details>
    </li>
  );
}

function Issue({ issue }: { issue: QualityIssue }) {
  return (
    <li className={`rounded-xl border p-3 ${issue.severity === 'must_fix' ? 'border-rose-500/30 bg-rose-500/5' : 'border-amber-500/30 bg-amber-500/5'}`}>
      <p className="text-xs font-black text-muted-foreground">{issue.location}</p>
      <p className="mt-0.5 text-sm font-bold text-foreground">{issue.message}</p>
      <p className="mt-1 text-xs leading-5 text-muted-foreground">{issue.action}</p>
    </li>
  );
}

/**
 * The whole decision on one card: what is new, who gets it, and one button.
 * Everything shown is worked out by the server from the records classes are set up from.
 */
export function ReleasePlanCard({ plan, quality, onOpenTopics, isAdmin, busy, repairing, repairNote, options, onRelease, onShare, onRepair }: {
  plan: ReleaseOverview;
  quality: QualityReport;
  /** Back to the topics, at the term that needs work. */
  onOpenTopics: OpenTopics;
  isAdmin: boolean;
  busy: boolean;
  repairing: boolean;
  repairNote: string;
  /** Session, term and level, for when the suggestion is not what is wanted. */
  options: ReactNode;
  onRelease: () => void;
  onShare: () => void;
  onRepair: () => void;
}) {
  const [allIssues, setAllIssues] = useState(false);
  const { title, words } = releaseHeadline(plan);
  const blocked = quality.readiness === 'not_ready';
  const issues = [...quality.mustFix, ...quality.improvements];
  const { classes, schools } = plan;
  const reach = [
    classes.willGet ? `${count(classes.willGet, 'class', 'classes')} will take ${plan.termLabel} from this${plan.running ? '' : ' when the term starts'}.` : '',
    classes.keep ? `${count(classes.keep, 'class', 'classes')} already ${classes.keep === 1 ? 'has its' : 'have their'} ${plan.termLabel} plan and will keep it.` : '',
    classes.own ? `${count(classes.own, 'online or special class', 'online or special classes')} ${classes.own === 1 ? 'follows' : 'follow'} a curriculum of ${classes.own === 1 ? 'its' : 'their'} own.` : '',
    schools.waiting.length ? `${schools.waiting.join(', ')} chose to wait and will not change.` : '',
  ].filter(Boolean);
  const Icon = plan.step === 'done' ? CheckCircleIcon : plan.step === 'missing' ? ExclamationTriangleIcon : SparklesIcon;
  const primary = 'inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary px-5 py-3 text-sm font-black text-primary-foreground hover:bg-primary/90 disabled:opacity-50 sm:w-auto';

  return (
    <div>
      <div className="flex items-start gap-3">
        <Icon className={`mt-0.5 h-6 w-6 shrink-0 ${plan.step === 'done' ? 'text-emerald-600 dark:text-emerald-400' : plan.step === 'missing' ? 'text-rose-600 dark:text-rose-400' : 'text-primary'}`} />
        <div className="min-w-0">
          <h2 className="text-lg font-black leading-tight text-foreground sm:text-xl">{title}</h2>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">{words}</p>
        </div>
      </div>

      <ul className="mt-4 divide-y divide-border rounded-2xl border border-border">
        {plan.rows.map((row) => <TermRow key={`${row.year}-${row.term}`} row={row} onOpenTopics={onOpenTopics} />)}
      </ul>

      {reach.length > 0 && (
        <ul className="mt-4 space-y-1 text-sm leading-6 text-foreground">
          {reach.map((line) => <li key={line}>{line}</li>)}
        </ul>
      )}

      {issues.length > 0 && plan.step !== 'write' && (
        <details open={blocked} className="mt-4 rounded-2xl border border-border">
          <summary className="flex min-h-12 cursor-pointer items-center justify-between gap-3 px-4 py-2.5 text-sm">
            <span className={`font-bold ${blocked ? 'text-rose-700 dark:text-rose-300' : 'text-foreground'}`}>
              {blocked ? `${count(quality.mustFix.length, 'thing')} to fix before release` : `Good to release. ${count(issues.length, 'suggestion')} to make it better.`}
            </span>
            <span className="shrink-0 text-xs font-bold text-muted-foreground">Quality {quality.score}/100</span>
          </summary>
          <div className="border-t border-border p-4">
            <ul className="space-y-2">{issues.slice(0, allIssues ? undefined : 3).map((issue, i) => <Issue key={`${issue.code}-${i}`} issue={issue} />)}</ul>
            {issues.length > 3 && <button type="button" onClick={() => setAllIssues((shown) => !shown)} className="mt-2 min-h-11 text-xs font-black text-primary">{allIssues ? 'Show fewer' : `Show all ${issues.length}`}</button>}
            <dl className="mt-3 grid grid-cols-1 gap-x-6 gap-y-1 text-xs sm:grid-cols-2">
              {Object.entries(quality.dimensions).map(([key, value]) => (
                <div key={key} className="flex justify-between gap-3"><dt className="text-muted-foreground">{DIMENSIONS[key] ?? key}</dt><dd className="font-black text-foreground">{value.score}</dd></div>
              ))}
            </dl>
            <div className="mt-4 flex flex-col gap-2 sm:flex-row">
              {isAdmin && (
                <button type="button" onClick={onRepair} disabled={repairing || busy} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-primary/40 px-4 py-2 text-sm font-black text-primary disabled:opacity-50">
                  {repairing ? <ArrowPathIcon className="h-4 w-4 animate-spin" /> : <SparklesIcon className="h-4 w-4" />}{repairing ? 'Improving…' : 'Improve these for me'}
                </button>
              )}
              <button type="button" onClick={() => onOpenTopics({})} className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border px-4 py-2 text-sm font-bold text-foreground hover:bg-muted">Edit them myself</button>
            </div>
          </div>
        </details>
      )}
      {repairNote && <p role="status" className="mt-3 rounded-xl border border-primary/20 bg-primary/5 p-3 text-sm leading-6 text-foreground">{repairNote}</p>}

      <details className="mt-4 text-sm">
        <summary className="min-h-11 cursor-pointer py-2.5 text-xs font-black text-primary">Change the term, session or level</summary>
        <div className="pt-1">{options}</div>
      </details>

      <div className="mt-2">
        {(plan.step === 'write' || plan.step === 'missing') && (
          <button type="button" onClick={() => onOpenTopics({ term: plan.rows.find((row) => row.state === 'missing')?.term ?? plan.term })} className={primary}>
            {plan.step === 'write' ? `Write ${plan.termLabel}` : 'Open the topics'}
          </button>
        )}
        {isAdmin && plan.step === 'release' && (
          <button type="button" onClick={onRelease} disabled={busy || repairing || blocked} className={primary}>
            {busy && <ArrowPathIcon className="h-4 w-4 animate-spin" />}{busy ? 'Releasing…' : `Release to ${count(schools.total - schools.waiting.length, 'school')}`}
          </button>
        )}
        {isAdmin && plan.step === 'share' && (
          <button type="button" onClick={onShare} disabled={busy} className={primary}>
            {busy && <ArrowPathIcon className="h-4 w-4 animate-spin" />}{busy ? 'Giving it…' : `Give it to ${count(schools.without.length, 'school')}`}
          </button>
        )}
      </div>
    </div>
  );
}
