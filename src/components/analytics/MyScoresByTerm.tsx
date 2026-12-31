'use client';

import { useEffect, useState } from 'react';
import { ScoresByTerm } from '@/components/analytics/ScoresByTerm';
import { termAverages, type TermAverage } from '@/lib/reports/term-averages';
import { allRows } from '@/lib/supabase/fetch-all-rows';
import { createClient } from '@/lib/supabase/client';

/** A learner's own published results, term after term. Shown only when there is something to compare. */
export function MyScoresByTerm({ learnerId }: { learnerId: string }) {
  const [rows, setRows] = useState<TermAverage[]>([]);
  useEffect(() => {
    let gone = false;
    void allRows<any>(createClient().from('student_progress_reports').select('id, report_term, report_period, overall_score, theory_score, practical_score').eq('student_id', learnerId).eq('is_published', true) as any)
      .then(({ data, error }) => {
        if (error) console.error('[my scores by term]', error.message);
        if (!gone) setRows(termAverages(data ?? []));
      });
    return () => { gone = true; };
  }, [learnerId]);
  return rows.length > 1 ? <ScoresByTerm title="My scores by term" rows={rows} /> : null;
}
