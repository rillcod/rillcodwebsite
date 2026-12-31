'use client';

import { Fragment } from 'react';
import { ArrowDownTrayIcon, ChatBubbleLeftRightIcon, UserPlusIcon } from '@/lib/icons';
import { MAIN_BUTTON, PeopleTools, PLAIN_BUTTON } from '@/components/people/PeopleList';
import { CRM_PIPELINE_STAGE_META } from '@/lib/crm/stages';
import { canWrite, findContacts, isQuiet, LIST_HEAD, listCsv, listRows, NO_FILTERS, phoneShown, schoolOf, SOURCES, stepOf, stepOfOne, stepWord, WHO, whoIs, type ContactFilters, type CrmContact } from '@/lib/crm/contact-list';
import { printHtml } from '@/lib/print/print-document';
import { escapeHtml } from '@/lib/partnerships/signing';
import type { Task } from '@/components/crm/FollowUps';

const STEPS = Object.fromEntries(CRM_PIPELINE_STAGE_META.map((s) => [s.value, s.label]));
const AT_FIRST = 40;

function Rows({ rows, bySchool, upTo, onMore, onOpen, onWrite }: { rows: CrmContact[]; bySchool: boolean; upTo: number; onMore: () => void; onOpen: (c: CrmContact) => void; onWrite: (c: CrmContact) => void }) {
  const left = rows.length - upTo;
  return (
    <section aria-label="Contacts" className="overflow-hidden rounded-2xl border border-border bg-card">
      <ul className="divide-y divide-border">
        {rows.slice(0, upTo).map((c, i, shown) => {
          const step = stepOf(c), school = schoolOf(c);
          const children = (c.family ?? []).map((child) => child.name).join(', ');
          return (
            <Fragment key={c.id}>
              {bySchool && (i === 0 || schoolOf(shown[i - 1]) !== school) && <li className="break-words bg-muted/60 px-4 py-2.5 text-sm font-bold text-foreground">{school} <span className="font-normal text-muted-foreground">{rows.filter((row) => schoolOf(row) === school).length}</span></li>}
              <li id={`contact-${c.id}`} className="flex items-center gap-1 pr-2 hover:bg-muted/40">
                <button type="button" onClick={() => onOpen(c)} className="min-h-16 min-w-0 flex-1 px-4 py-3.5 text-left">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="break-words text-base font-bold text-foreground">{c.full_name}</span>
                    {step && <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${stepWord(step).color}`}>{stepOfOne(step)}</span>}
                  </span>
                  {children && <span className="mt-0.5 block break-words text-sm text-foreground">{children}</span>}
                  <span className="mt-0.5 block break-words text-sm text-muted-foreground">{[whoIs(c.role), !bySchool && c.school_name, phoneShown(c) || 'no phone number'].filter(Boolean).join(', ')}</span>
                  {isQuiet(c) && <span className="block text-sm font-semibold text-amber-900 dark:text-amber-300">Asked us to stop writing</span>}
                </button>
                {canWrite(c) && <button type="button" onClick={() => onWrite(c)} aria-label={`Write to ${c.full_name}`} className="grid size-12 shrink-0 place-items-center rounded-full text-emerald-800 hover:bg-emerald-500/15 dark:text-emerald-300"><ChatBubbleLeftRightIcon className="size-6" /></button>}
              </li>
            </Fragment>
          );
        })}
      </ul>
      {left > 0 && <button type="button" onClick={onMore} className="min-h-14 w-full border-t border-border text-sm font-semibold text-primary hover:bg-muted">Show {Math.min(left, AT_FIRST)} more ({left} left)</button>}
    </section>
  );
}

/** Find somebody, see where each family stands, and open or write to them. */
export function ContactList({ all, filters: f, onFilters, source, onSource, everyone, onEveryone, session, onSession, sessionLabel, late, busy, problem, more, onMore, onRefresh, onOpen, onOpenId, onWrite, onAdd, onTidy }: {
  all: CrmContact[]; filters: ContactFilters; onFilters: (next: ContactFilters) => void;
  source: string; onSource: (value: string) => void; everyone: boolean; onEveryone: (on: boolean) => void;
  session: boolean; onSession: (on: boolean) => void; sessionLabel: string;
  late: Task[]; busy: boolean; problem: string; onRefresh: () => void;
  /** How far down the list was opened, kept while a person is open. It counts for one search only. */ more: { list: string; upTo: number }; onMore: (more: { list: string; upTo: number }) => void;
  onOpen: (c: CrmContact) => void; onOpenId: (id: string) => void; onWrite: (people: CrmContact[]) => void; onAdd?: () => void; onTidy?: () => void;
}) {
  const { rows, steps, total } = findContacts(all, f);
  const set = (change: Partial<ContactFilters>) => onFilters({ ...f, ...change });
  const list = JSON.stringify([f, source, everyone, session]), upTo = more.list === list ? more.upTo : AT_FIRST;
  const reachable = rows.filter((c) => canWrite(c) && c.role !== 'student');
  const count = (key: (c: CrmContact) => string) => all.reduce<Record<string, number>>((now, c) => ({ ...now, [key(c)]: (now[key(c)] ?? 0) + 1 }), {});
  const who = count((c) => c.role), schools = count(schoolOf);

  const print = () => printHtml(`<!doctype html><html><head><meta charset="utf-8"><title>Rillcod contacts</title><style>@page{size:A4 landscape;margin:12mm}body{font:10.5pt Arial,sans-serif;color:#0f172a}h1{font-size:16pt;margin:0}p{margin:2pt 0 10pt;color:#475569}table{width:100%;border-collapse:collapse}thead{display:table-header-group}th{text-align:left;background:#e8eefc;padding:5pt}td{padding:5pt;border-bottom:1px solid #cbd5e1;overflow-wrap:anywhere;vertical-align:top}tr{break-inside:avoid}</style></head><body><h1>Rillcod Technologies contacts</h1><p>${rows.length} people, ${new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}</p><table><thead><tr>${LIST_HEAD.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${listRows(rows).map((row) => `<tr>${row.map((v) => `<td>${escapeHtml(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></body></html>`);
  const save = () => {
    const url = URL.createObjectURL(new Blob([listCsv(rows)], { type: 'text/csv;charset=utf-8' })), a = document.createElement('a');
    a.href = url; a.download = 'Rillcod contacts.csv'; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="space-y-4 text-foreground">
      <header className="flex items-center justify-between gap-3">
        <h2 className="text-2xl font-bold">Contacts</h2>
        {onAdd && <button type="button" onClick={onAdd} className={`${MAIN_BUTTON} gap-2`}><UserPlusIcon className="size-5" /> Add</button>}
      </header>

      {late.length > 0 && (
        <details className="rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4">
          <summary className="min-h-12 cursor-pointer py-3.5 font-bold text-amber-950 dark:text-amber-200">{late.length} {late.length === 1 ? 'follow-up is' : 'follow-ups are'} late</summary>
          <ul className="space-y-2 pb-3">{late.map((t) => <li key={t.id}><button type="button" onClick={() => onOpenId(t.contact_id)} className="min-h-12 w-full rounded-xl bg-background px-3 py-2 text-left text-sm hover:bg-muted"><b className="block">{t.contact_name}</b>{t.title}</button></li>)}</ul>
        </details>
      )}

      <PeopleTools search={f.search} onSearch={(search) => set({ search })} hint="Parent, child, phone or school"
        kinds={steps} labels={STEPS} kind={f.step} total={total} onKind={(step) => set({ step })}
        filters={[
          { key: 'who', label: 'Who', value: f.who, onChange: (v) => set({ who: v }), choices: Object.keys(WHO).filter((key) => who[key]).map((key) => ({ value: key, label: `${WHO[key][1]} (${who[key]})` })) },
          { key: 'school', label: 'School', value: f.school, onChange: (school) => set({ school }), choices: Object.keys(schools).sort().map((name) => ({ value: name, label: `${name} (${schools[name]})` })) },
          { key: 'source', label: 'Came from', value: source, onChange: onSource, choices: ['consent_form', 'form_capture', 'dropped_payment', 'portal_registration', 'school_partnership', 'whatsapp', 'manual'].map((value) => ({ value, label: SOURCES[value] })) },
          { key: 'also', label: 'Also show', all: `Nobody else (learners are from ${sessionLabel})`, value: everyone ? 'everyone' : session ? 'all' : 'old', onChange: (v) => { onEveryone(v === 'everyone'); onSession(v === 'all'); },
            choices: [{ value: 'old', label: 'Learners from past sessions' }, { value: 'everyone', label: 'Everybody: staff, and learners with no number' }] },
        ]}
        sort={f.order} onSort={(order) => set({ order })} sorts={[{ value: 'name', label: 'By name' }, { value: 'newest', label: 'Newest first' }, { value: 'school', label: 'By school' }]}
        onClear={() => { onFilters(NO_FILTERS); onSource('all'); onEveryone(false); onSession(true); }} count={rows.length} busy={busy} onRefresh={onRefresh} />

      {problem && <p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm font-semibold text-rose-800 dark:text-rose-200">{problem}</p>}

      {busy && !all.length ? <p role="status" className="py-12 text-center text-sm text-muted-foreground">Opening your contacts…</p>
        : rows.length ? <Rows rows={rows} upTo={upTo} onMore={() => onMore({ list, upTo: upTo + AT_FIRST })} bySchool={f.order === 'school'} onOpen={onOpen} onWrite={(c) => onWrite([c])} />
        : !problem && <p className="rounded-2xl border border-border bg-card px-4 py-12 text-center text-sm text-muted-foreground">Nobody matches. Try fewer letters, or clear the search and filters.</p>}

      {rows.length > 0 && (
        <details className="rounded-2xl border border-border bg-card px-4">
          <summary className="min-h-12 cursor-pointer py-3.5 text-sm font-semibold">More to do with {rows.length === 1 ? 'this 1 person' : `these ${rows.length} people`}</summary>
          <div className="flex flex-col gap-2 pb-4 sm:flex-row sm:flex-wrap">
            {reachable.length > 0 && <button type="button" className={PLAIN_BUTTON} onClick={() => onWrite(reachable)}>Write to {reachable.length} {reachable.length === 1 ? 'person' : 'people'}</button>}
            <button type="button" className={PLAIN_BUTTON} onClick={print}>Print the list</button>
            <button type="button" className={`${PLAIN_BUTTON} gap-2`} onClick={save}><ArrowDownTrayIcon className="size-4" /> Save as a spreadsheet</button>
            {onTidy && <button type="button" className={PLAIN_BUTTON} onClick={onTidy}>Join repeated contacts</button>}
          </div>
        </details>
      )}
    </div>
  );
}
