'use client';

import { useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowPathIcon, ShieldCheckIcon } from '@/lib/icons';
import { AtRiskList } from '@/components/analytics/AtRiskList';
import MessagesPanel from '@/components/communication/MessagesPanel';
import { OperationsHealthPanel } from '@/components/office/OperationsHealthPanel';
import { OperationsPerformancePanel } from '@/components/office/OperationsPerformancePanel';
import MobilePageHero from '@/components/mobile/MobilePageHero';
import { MOBILE_PAGE_BOTTOM } from '@/components/mobile/mobile-styles';
import { countFigures } from '@/lib/accountability/figures';
import type { SystemState, Week } from '@/lib/accountability/week';
import { generateAccountabilityPdf } from '@/lib/accountability/report';
import { fmtDate, type AccountabilityTab, type ClassFigures, type Coverage, type DraftPile, type LearnerRecords, type Person, type SchoolFigures, type TeacherFigures } from '@/lib/accountability/types';
import ClassesPanel, { type ClassWant } from './ClassesPanel';
import DraftsPanel from './DraftsPanel';
import MoveUpDialog, { type MoveUpPlan } from './MoveUpDialog';
import OverviewTab, { type Todo } from './OverviewTab';
import ParentReachOutModal from './ParentReachOutModal';
import SchoolExplorer from './SchoolExplorer';
import SchoolsTab from './SchoolsTab';
import TeacherAccountabilityPanel from './TeacherAccountabilityPanel';
import { BTN, FIELD, MAIN_BTN, learners } from './look';

const TABS: Array<{ id: AccountabilityTab; label: string }> = [
  { id: 'overview', label: 'Overview' }, { id: 'schools', label: 'Schools' }, { id: 'teachers', label: 'Teachers and classes' },
  { id: 'messages', label: 'Messages we sent' }, { id: 'system', label: 'System check' },
];
type Teaching = 'teachers' | 'classes' | 'drafts' | 'help';
type Said = { good: boolean; text: string } | null;

const post = async (url: string, body: unknown) => {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || 'That did not work. Please try again.');
  return json;
};
const wrong = (e: unknown): Said => ({ good: false, text: e instanceof Error ? e.message : 'That did not work. Please try again.' });

export default function AccountabilityDashboard({
  coverage, people, schools, classes, teachers, drafts, records, week, system, cleanUp, loading, refreshing, error, warnings, syncFeedback, syncingClasses, pollInterval, setPollInterval, onRefresh, onSyncClasses, generatedBy,
}: {
  coverage: Coverage | null; people: Person[]; schools: SchoolFigures[]; classes: ClassFigures[]; teachers: TeacherFigures[]; drafts: DraftPile[] | null; records: LearnerRecords | null; week: Week | null; system: SystemState | null;
  /** Empty or test accounts found by the Academic Office. */
  cleanUp: number;
  loading: boolean; refreshing: boolean; error: string | null; warnings: string[]; syncFeedback: string | null; syncingClasses: boolean;
  pollInterval: number; setPollInterval: (n: number) => void; onRefresh: (force?: boolean) => void; onSyncClasses: () => void; generatedBy?: string;
}) {
  const router = useRouter(), address = useSearchParams(), asked = address.get('tab');
  // The tab lives in the address, so a link can open it and Back returns to it.
  const tab: AccountabilityTab = TABS.find((t) => t.id === asked)?.id ?? 'overview';
  const setTab = (next: AccountabilityTab) => router.push(next === 'overview' ? '/dashboard/accountability' : `/dashboard/accountability?tab=${next}`, { scroll: false });
  const openSchool = (id: string) => router.push(`/dashboard/accountability?tab=schools${id ? `&school=${id}` : ''}`);
  const opened = tab === 'schools' && address.get('school') ? schools.find((s) => (s.id || 'none') === address.get('school')) : undefined;
  const [teaching, setTeaching] = useState<Teaching>('teachers');
  const [classWant, setClassWant] = useState<ClassWant>('all');
  const [schoolSearch, setSchoolSearch] = useState('');
  const [writing, setWriting] = useState(false);
  const [plan, setPlan] = useState<MoveUpPlan | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [said, setSaid] = useState<Said>(null);

  // The one count. Every tab, the report and the to-do list read this and nothing else.
  const totals = useMemo(() => countFigures(people), [people]);
  const term = coverage?.term_context ? `${coverage.term_context.term_label} ${coverage.term_context.academic_year}` : '';

  // Names live on one page only: People. This page counts them, and opens that list already narrowed.
  const peopleLink = (family: 'current_term' | 'old_term' | 'gone', missing = '', school = '') =>
    `/dashboard/records?${new URLSearchParams({ type: 'Student', family, ...(missing && { term: missing }), ...(school && { school }) })}`;
  const openTeaching = (part: Teaching, which: ClassWant = 'all') => { setTeaching(part); setClassWant(which); setTab('teachers'); };

  const mismatched = people.filter((p) => (p.flags ?? []).includes('class_mismatch')).length;
  const todo: Todo[] = [
    { key: 'check', count: totals.check, title: 'Learners not checked yet', about: `From last session, in ${classes.filter((c) => c.check > 0).length} classes. The teacher says who is still here and who left. Until then they are not counted.`, button: 'See the classes', onClick: () => openTeaching('classes', 'check') },
    { key: 'class', count: totals.here - totals.placed, title: 'Learners with no class', about: 'They cannot see lessons, exams or results until they have one.', button: 'Put them in a class', href: peopleLink('current_term', 'no_class'), urgent: true },
    { key: 'mismatch', count: mismatched, title: 'Learners with the wrong class on their account', about: 'This puts the class from the register on their account.', button: syncingClasses ? 'Correcting…' : 'Correct them', onClick: onSyncClasses },
    { key: 'waiting', count: totals.waiting, title: 'Results written but not published', about: 'Families cannot see them yet.', button: 'See whose', onClick: () => openTeaching('drafts'), urgent: true },
    { key: 'none', count: totals.none, title: 'Learners with no result this term', about: 'Nothing has been written for them.', button: 'See the classes', onClick: () => openTeaching('classes', 'missing') },
    { key: 'contact', count: totals.here - totals.reach, title: 'Learners whose parent we cannot reach', about: 'No phone number and no email.', button: 'See their names', href: peopleLink('current_term', 'no_contact') },
    { key: 'jobs', count: system?.late.length ?? 0, title: 'Automatic jobs that did not run on time', about: `${system?.late.join(', ')}.`, button: 'Open System check', onClick: () => setTab('system'), urgent: true },
    { key: 'unsent', count: system?.unsent ?? 0, title: 'Messages that never left us', about: 'Nobody got them.', button: 'Look at them', href: '/dashboard/accountability?tab=messages&view=fix' },
    { key: 'clean', count: cleanUp, title: 'Empty or test accounts', about: 'Old accounts with no class, parent or results.', button: 'Look at them', href: '/dashboard/academic#academic-exceptions' },
  ].filter((item) => item.count > 0);

  const makePdf = async () => {
    setBusy('pdf'); setSaid(null);
    try {
      await generateAccountabilityPdf({ term, people, totals, schools, classes, drafts, generatedBy });
      setSaid({ good: true, text: 'The report is in your downloads.' });
    } catch (e) { setSaid(wrong(e)); } finally { setBusy(null); }
  };

  const checkLists = async () => {
    setBusy('lists'); setSaid(null);
    try {
      const res = await fetch('/api/admin/roster-integrity', { cache: 'no-store' });
      const scan = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(scan.error || 'The class lists could not be checked.');
      const twice = scan.stale_rosters_count ?? 0, old = scan.stale_enrollments_count ?? 0;
      if (!twice && !old) return setSaid({ good: true, text: `All ${scan.checked_students} learners are on one class list only.` });
      const found = `${learners(twice)} still on an old class list as well, and ${old} old programme record${old === 1 ? '' : 's'}`;
      if (!confirm(`Found ${found}.\n\nRemove the old ones and keep the class each learner is in now? Summer school and other special programmes are not touched.`)) return setSaid({ good: false, text: `Found ${found}. Nothing was changed.` });
      const fixed = await post('/api/admin/roster-integrity', { confirm: true });
      setSaid({ good: true, text: fixed.message || 'The class lists are corrected.' });
      onRefresh(true);
    } catch (e) { setSaid(wrong(e)); } finally { setBusy(null); }
  };

  const lookMoveUp = async (id: string, name: string) => {
    setBusy(id); setSaid(null);
    try {
      const found = await post(`/api/admin/schools/${id}/rollover`, { dry_run: true });
      const rows = (found.plan ?? []).filter((row: any) => row.student_count > 0);
      if (!rows.length) return setSaid({ good: false, text: `Nobody at ${name} is ready to move up.` });
      setPlan({
        schoolId: id, schoolName: name, currentSession: found.current_session || '',
        availableClasses: found.available_classes ?? [], skippedClasses: found.skipped_classes ?? [],
        requireTeacherConfirmation: true, rows: rows.map((row: any) => ({ ...row, enabled: true })),
      });
    } catch (e) { setSaid(wrong(e)); } finally { setBusy(null); }
  };

  const moveUp = async () => {
    if (!plan) return;
    setBusy('move');
    try {
      const done = await post(`/api/admin/schools/${plan.schoolId}/rollover`, {
        dry_run: false, require_teacher_confirmation: plan.requireTeacherConfirmation,
        overrides: plan.rows.map((row) => ({ row_key: row.row_key, enabled: row.enabled, action: row.action, to_class_id: row.to_class_id })),
      });
      setSaid({ good: true, text: done.message || `The classes at ${plan.schoolName} have moved up.` });
      setPlan(null);
      onRefresh(true);
    } catch (e) { setSaid(wrong(e)); } finally { setBusy(null); }
  };

  const tabButton = (on: boolean) => `min-h-11 rounded-xl border px-3 text-sm font-semibold last:odd:col-span-2 sm:px-4 ${on ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-foreground hover:border-primary/50'}`;
  const note = (good: boolean) => `rounded-xl border px-4 py-3 text-sm font-semibold ${good ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200' : 'border-amber-500/30 bg-amber-500/10 text-amber-900 dark:text-amber-200'}`;

  return (
    <div className={`mx-auto max-w-[1400px] space-y-5 p-4 sm:p-6 lg:p-8 ${MOBILE_PAGE_BOTTOM}`}>
      <MobilePageHero
        badge={term || 'This term'}
        title="Monitoring"
        description="What is really happening, what is waiting, and whose work it is."
        icon={ShieldCheckIcon}
        actions={
          <>
            <button type="button" onClick={() => setWriting(true)} className={MAIN_BTN}>Message parents</button>
            <button type="button" onClick={() => onRefresh(true)} disabled={loading || refreshing} className={BTN}>
              <ArrowPathIcon aria-hidden className={`h-4 w-4 ${loading || refreshing ? 'animate-spin' : ''}`} />Refresh
            </button>
            <button type="button" onClick={() => void makePdf()} disabled={busy === 'pdf' || !people.length} className={BTN}>{busy === 'pdf' ? 'Making it…' : 'Full report'}</button>
          </>
        }
      />

      {error && <p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm font-semibold text-rose-700 dark:text-rose-300">{error}</p>}
      {warnings.length > 0 && <ul role="alert" className={`${note(false)} space-y-1`}>{warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
      {syncFeedback && <p role="status" className={note(!syncFeedback.startsWith('Error'))}>{syncFeedback}</p>}
      {said && <p role="status" className={note(said.good)}>{said.text}</p>}

      <nav aria-label="Parts of this page" className="grid grid-cols-2 gap-1.5 sm:flex sm:flex-wrap">
        {TABS.map((t) => <button key={t.id} type="button" aria-current={tab === t.id ? 'page' : undefined} onClick={() => setTab(t.id)} className={tabButton(tab === t.id)}>{t.label}</button>)}
      </nav>

      {tab === 'messages' ? <MessagesPanel /> : tab === 'system' ? (
        <div className="space-y-6">
          <OperationsHealthPanel embedded />
          <section className="space-y-3"><h2 className="text-lg font-bold text-foreground">Help requests and what families said</h2><OperationsPerformancePanel embedded /></section>
        </div>
      ) : !people.length ? (
        loading ? <p className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground"><ArrowPathIcon className="h-5 w-5 animate-spin text-primary" /> Counting…</p> : null
      ) : (
        <div className={`space-y-8 ${refreshing ? 'pointer-events-none opacity-60' : ''}`}>
          {tab === 'overview' && <OverviewTab totals={totals} schools={schools} classes={classes} teachers={teachers} records={records} week={week} todo={todo} peopleLink={peopleLink} openTeachers={() => openTeaching('teachers')} openSchool={openSchool} />}
          {tab === 'schools' && (opened
            ? <SchoolExplorer key={opened.id} school={opened} people={people} classes={classes} learnersLink={peopleLink(opened.here ? 'current_term' : opened.check ? 'old_term' : 'gone', '', opened.id ? opened.name : 'none')} back={() => openSchool('')} moveUp={() => void lookMoveUp(opened.id, opened.name)} busy={busy === opened.id} />
            : <SchoolsTab schools={schools} search={schoolSearch} setSearch={setSchoolSearch} openSchool={openSchool} />)}
          {tab === 'teachers' && (
            <div className="space-y-4">
              <div role="group" aria-label="What to look at" className="grid grid-cols-2 gap-1.5 sm:flex sm:flex-wrap">
                {([['teachers', 'Teachers'], ['classes', 'Classes'], ['drafts', 'Results to publish'], ['help', 'Need help']] as const).map(([id, label]) => (
                  <button key={id} type="button" aria-pressed={teaching === id} onClick={() => setTeaching(id)} className={`min-h-11 rounded-xl px-4 text-sm font-semibold ${teaching === id ? 'bg-primary/15 text-primary ring-1 ring-primary/40' : 'bg-muted/50 text-foreground hover:bg-muted'}`}>{label}</button>
                ))}
              </div>
              {teaching === 'teachers' && <TeacherAccountabilityPanel holiday={week?.holiday} />}
              {teaching === 'classes' && <ClassesPanel classes={classes} want={classWant} setWant={setClassWant} />}
              {teaching === 'drafts' && <DraftsPanel drafts={drafts} />}
              {teaching === 'help' && <AtRiskList />}
            </div>
          )}

          <footer className="flex flex-col gap-3 border-t border-border pt-4 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
            <span>{coverage?.generated_at ? `Counted ${fmtDate(coverage.generated_at)}` : ''}</span>
            <div className="flex flex-col gap-2 sm:flex-row">
              <button type="button" onClick={() => void checkLists()} disabled={busy === 'lists'} className={`${BTN} whitespace-nowrap`}>{busy === 'lists' ? 'Checking…' : 'Check class lists'}</button>
              <select value={pollInterval} onChange={(e) => setPollInterval(Number(e.target.value))} aria-label="Refresh by itself" className={FIELD}>
                <option value={0}>Refresh by itself: off</option>
                <option value={30000}>Every 30 seconds</option>
                <option value={60000}>Every minute</option>
                <option value={300000}>Every 5 minutes</option>
              </select>
            </div>
          </footer>
        </div>
      )}

      {plan && <MoveUpDialog plan={plan} setPlan={setPlan} busy={busy === 'move'} run={moveUp} />}
      <ParentReachOutModal isOpen={writing} onClose={() => setWriting(false)} onSuccess={() => onRefresh(true)} />
    </div>
  );
}
