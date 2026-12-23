'use client';

import { useState } from 'react';
import {
  CARD_STYLE_LABELS, CARD_TEMPLATE_LABELS, cardFormatLock,
  type CardFormat, type CardFormatRow, type CardStyle, type CardTemplate,
} from '@/lib/reports/card-format';

type Everyone = {
  rows: readonly CardFormatRow[];
  period?: string | null;
  term?: string | null;
  isAdmin: boolean;
  save: (scope: 'term' | 'session', period: string | null | undefined, term: string | null | undefined, format: CardFormat | null) => Promise<string | null>;
};

export function ReportAppearanceControls({ template, style, onTemplateChange, onStyleChange, everyone }: {
  template: CardTemplate;
  style: CardStyle;
  onTemplateChange: (value: CardTemplate) => void;
  onStyleChange: (value: CardStyle) => void;
  /** Lets an admin set one format for everybody, and shows others that it is set. */
  everyone?: Everyone;
}) {
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const lock = everyone ? cardFormatLock(everyone.rows, { report_period: everyone.period, report_term: everyone.term }) : null;
  const shownTemplate = lock?.template ?? template;
  const shownStyle = lock?.style ?? style;

  const save = async (scope: 'term' | 'session', format: CardFormat | null) => {
    if (!everyone) return;
    setSaving(true);
    setProblem(await everyone.save(scope, everyone.period, everyone.term, format));
    setSaving(false);
  };
  const button = 'min-h-11 rounded-md border border-border bg-background px-3 text-sm font-medium text-foreground hover:bg-muted disabled:opacity-50';
  const select = 'min-h-11 rounded-md border border-border bg-background px-3 text-foreground disabled:opacity-60';

  return (
    <details className="w-full rounded-lg border border-border bg-card sm:w-auto">
      <summary className="min-h-11 cursor-pointer px-3 py-3 text-sm font-medium text-foreground">
        Report appearance{lock ? ' · set for everyone' : ''}
      </summary>
      <div className="flex flex-wrap gap-3 border-t border-border p-3">
        <label className="flex flex-1 flex-col gap-1 text-sm text-muted-foreground">
          Layout
          <select disabled={Boolean(lock)} value={shownTemplate} onChange={e => onTemplateChange(e.target.value as CardTemplate)} className={select}>
            {(Object.keys(CARD_TEMPLATE_LABELS) as CardTemplate[]).map((id) => <option key={id} value={id}>{CARD_TEMPLATE_LABELS[id]}</option>)}
          </select>
        </label>
        {shownTemplate === 'modern' && (
          <label className="flex flex-1 flex-col gap-1 text-sm text-muted-foreground">
            Style
            <select disabled={Boolean(lock)} value={shownStyle} onChange={e => onStyleChange(e.target.value as CardStyle)} className={select}>
              {(Object.keys(CARD_STYLE_LABELS) as CardStyle[]).map((id) => <option key={id} value={id}>{CARD_STYLE_LABELS[id]}</option>)}
            </select>
          </label>
        )}
        {lock && (
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-muted-foreground">Everyone uses this format for {lock.label}.</p>
            {everyone?.isAdmin && (
              <button type="button" disabled={saving} onClick={() => void save(lock.scope, null)} className={button}>
                {saving ? 'Saving…' : 'Unlock'}
              </button>
            )}
          </div>
        )}
        {!lock && everyone?.isAdmin && everyone.period && (
          <div className="flex w-full flex-wrap items-center gap-2">
            <p className="w-full text-sm text-muted-foreground">Make everyone use this format for:</p>
            {everyone.term && (
              <button type="button" disabled={saving} onClick={() => void save('term', { template, style })} className={button}>
                {everyone.term} {everyone.period}
              </button>
            )}
            <button type="button" disabled={saving} onClick={() => void save('session', { template, style })} className={button}>
              The whole {everyone.period} session
            </button>
          </div>
        )}
        {problem && <p role="alert" className="w-full text-sm font-medium text-rose-700 dark:text-rose-300">{problem}</p>}
      </div>
    </details>
  );
}
