'use client';

import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import MoneyHub from '@/components/finance/MoneyHub';
import { SchoolBillingDocsPanel } from '@/components/finance/ops/SchoolBillingDocsPanel';
import { PaymentsWatch } from './PaymentsWatch';
import { WhoPaid } from './WhoPaid';

/** The first page of the Finance Center. The office sees every school and what to do; one school opens with its learners and its papers. */
export function FeesHome({ role }: { role: string }) {
  const asked = useSearchParams();
  const school = asked.get('school') || asked.get('schoolId') || '';
  // The school on the page, also when it was not chosen by hand. The papers below are for the same one.
  const [shown, setShown] = useState('');
  // The learners, or the money and its papers. Each is one press away, at the top.
  const papers = asked.get('view') === 'papers' || asked.get('tab') === 'billing';
  const turnTo = (view: 'learners' | 'papers') => {
    const url = new URL(window.location.href);
    if (view === 'papers') url.searchParams.set('view', view); else url.searchParams.delete('view');
    window.history.pushState(null, '', url.toString());
  };
  const go = (id: string, term = '', view = '') => {
    const url = new URL(window.location.href);
    for (const key of ['schoolId', 'remind', 'tab', 'ops', 'school', 'term', 'view']) url.searchParams.delete(key);
    url.searchParams.set('workspace', 'paid');
    if (id) url.searchParams.set('school', id);
    if (id && term) url.searchParams.set('term', term);
    if (id && view) url.searchParams.set('view', view);
    window.history.pushState(null, '', url.toString());
    window.scrollTo({ top: 0 });
  };

  if (role === 'admin' && !school) return <PaymentsWatch onOpen={go}><MoneyHub brief /></PaymentsWatch>;
  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        {role === 'admin' && <button type="button" className="min-h-11 self-start font-semibold text-primary" onClick={() => go('')}>‹ All schools</button>}
        <div role="group" aria-label="Part of the school" className="grid grid-cols-[2fr_3fr] gap-1 rounded-xl border border-border bg-card p-1 sm:w-96">
          {([[false, 'Learners'], [true, 'Settlement and papers']] as const).map(([key, name]) => <button key={name} type="button" aria-pressed={papers === key} onClick={() => turnTo(key ? 'papers' : 'learners')} className={`min-h-11 rounded-lg px-2 text-sm font-semibold ${papers === key ? 'bg-primary text-primary-foreground' : 'text-foreground hover:bg-muted'}`}>{name}</button>)}
        </div>
      </div>
      <div className={papers ? 'hidden' : 'space-y-4'}>
      {/* What a school owes comes before its long list of learners. */}
      {role === 'school' && <MoneyHub brief />}
      <WhoPaid key={school} role={role} besidePapers onPick={go} onOpened={setShown} onPapers={() => { turnTo('papers'); window.scrollTo({ top: 0 }); }} />
      {role === 'teacher' && <MoneyHub brief />}
      </div>
      {papers && shown && <SchoolBillingDocsPanel key={shown} forSchool={shown} />}
    </div>
  );
}
