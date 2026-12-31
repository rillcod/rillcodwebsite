'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { matchesPerson } from '@/lib/people/search';
import { toast } from 'sonner';
import Modal from '@/components/ui/Modal';
import { ScaledIframePreview } from '@/components/finance/ops/ScaledIframePreview';
import {
  buildListGroups, classColumns, classListCsv, classListHtml, columnsWithData, fillIn, LIST_COLUMNS, LIST_PRESETS, NAMES_ON_SCREEN, listCell, normalizeListConfig, pastTermStudents,
  withoutSchoolInSection, withRightHeadings, type ListColumn, type ListConfig, type ListStudent,
} from '@/lib/classes/class-list';
import { downloadListPdf } from '@/lib/classes/class-list-pdf';
import { printHtml } from '@/lib/print/print-document';
import { compareClassNames } from '@/lib/cards/exportRoster';
import { shortClass } from '@/lib/timetable/class-times';

type ClassOption = {
  id: string; name: string; schoolName?: string | null;
  /** Learners on its list in each earlier term. A class with none that term is not offered for it. */
  termCounts?: Record<string, number>;
  /** Closed or hidden today, so it is offered only for an earlier term. */
  away?: boolean;
};
type SavedLayout = { id: string; classId: string; title: string; config: ListConfig };
type SavedList = { id: string; classId: string; className: string; title: string; count: number; updated_at: string; config: ListConfig };

const INPUT = 'min-h-11 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground focus:border-primary focus:outline-none';
const CHIP = 'min-h-10 rounded-lg border px-3 text-sm font-semibold transition-colors';
const ON = 'border-primary bg-primary/10 text-primary';
const OFF = 'border-border bg-card text-foreground hover:border-primary/50';
const BTN = 'min-h-11 rounded-lg border border-border bg-card px-4 text-sm font-bold text-foreground hover:border-primary/50 disabled:opacity-50';

async function readJson(res: Response, fallback: string) {
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || fallback);
  return json;
}

/** The one window for printing names, from any screen: choose the columns, print, save and reopen. */
export function ClassListMaker({ classes: allClasses = [], initialIds = [], terms = [], initialTerm = '', people: shownPeople, start, session: sessionNow, onClose }: {
  classes?: ClassOption[]; initialIds?: string[];
  /** Earlier terms that can be printed, and the one to start on. */
  terms?: Array<{ id: string; label: string }>; initialTerm?: string;
  /** The names a screen is showing. When given, exactly these are listed and no class is chosen. */
  people?: ListStudent[];
  /** The heading and columns that suit the screen it is opened from. */
  start?: Partial<ListConfig>;
  session: string; onClose: () => void;
}) {
  const [details, setDetails] = useState<ReadonlyMap<string, Partial<ListStudent>>>(new Map());
  const [detailNote, setDetailNote] = useState<'' | 'loading' | 'failed'>('');
  const people = useMemo(() => shownPeople && fillIn(shownPeople, details), [shownPeople, details]);
  const [find, setFind] = useState('');
  const [tab, setTab] = useState<'make' | 'bank'>('make');
  const [term, setTerm] = useState(initialTerm);
  const then = terms.find((t) => t.id === term) ?? null;
  const session = then?.label ?? sessionNow;
  const classes = useMemo(() => allClasses.filter((c) => then ? !c.termCounts || (c.termCounts[then.id] ?? 0) > 0 : !c.away), [allClasses, then]);
  const listed = useMemo(() => (find.trim() ? classes.filter((c) => matchesPerson([c.name, c.schoolName], find)) : classes), [classes, find]);
  const [picked, setPicked] = useState<string[]>(initialIds);
  const [loaded, setLoaded] = useState<Record<string, ListStudent[]>>({});
  const [failed, setFailed] = useState<Record<string, string>>({});
  const [config, setConfig] = useState<ListConfig>(shownPeople ? { ...NAMES_ON_SCREEN, ...start } : LIST_PRESETS[0].config);
  const [blank, setBlank] = useState('');
  const [layouts, setLayouts] = useState<SavedLayout[]>([]);
  const [bank, setBank] = useState<SavedList[]>([]);
  const [bankNote, setBankNote] = useState('');
  const [busy, setBusy] = useState(false);
  /** The saved list being looked at. */
  const [seen, setSeen] = useState<{ doc: SavedList; html: string } | null>(null);
  /** On a phone the choices are folded, so the paper is seen first. */
  const [more, setMore] = useState(false);

  const nameOf = useCallback((id: string) => allClasses.find((c) => c.id === id)?.name ?? 'Class', [allClasses]);
  // The same class has a different list in each term.
  const keyOf = useCallback((id: string) => `${then?.id ?? ''}|${id}`, [then?.id]);
  const set = (patch: Partial<ListConfig>) => setConfig((c) => ({ ...c, ...patch }));

  // Always read fresh, so a phone number saved a moment ago is on the list.
  const loadStudents = useCallback(async (id: string) => {
    const key = keyOf(id);
    try {
      const json = await readJson(await fetch(then ? `/api/classes/${id}/term-history?term_id=${then.id}` : `/api/classes/${id}/students`, { cache: 'no-store' }), 'could not be loaded');
      const list: ListStudent[] = then
        ? pastTermStudents(json.students ?? [], nameOf(id), allClasses.find((c) => c.id === id)?.schoolName)
        : (json.students ?? []).map((s: ListStudent) => ({ ...s, class_name: nameOf(id) }));
      setFailed(({ [key]: _gone, ...rest }) => rest);
      setLoaded((all) => ({ ...all, [key]: list }));
    } catch (e) {
      setFailed((all) => ({ ...all, [key]: e instanceof Error ? e.message : 'could not be loaded' }));
    }
  }, [nameOf, keyOf, then, allClasses]);

  // A screen knows only what it shows. Parent phones, birthdays and the rest are read once, when the window opens.
  const loadDetails = useCallback(async () => {
    const ids = (shownPeople ?? []).filter((p) => !p.kind || p.kind === 'Student').map((p) => p.id);
    if (!ids.length) return;
    setDetailNote('loading');
    try {
      const parts = await Promise.all(Array.from({ length: Math.ceil(ids.length / 300) }, async (_, i) =>
        (await readJson(await fetch('/api/people/list-details', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: ids.slice(i * 300, (i + 1) * 300) }),
        }), 'could not be loaded')).people as ListStudent[]));
      setDetails(new Map(parts.flat().map((p) => [p.id, p])));
      setDetailNote('');
    } catch { setDetailNote('failed'); }
    // The names are fixed while the window is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the server once, then sets what it said
  useEffect(() => { void loadDetails(); }, [loadDetails]);

  const loadSaved = useCallback(async (ids: string[]) => {
    const results = await Promise.all(ids.map(async (id) => {
      try { return { id, json: await readJson(await fetch(`/api/classes/${id}/lists`, { cache: 'no-store' }), 'The saved lists could not be loaded.') }; }
      catch (e) { return { id, error: e instanceof Error ? e.message : 'The saved lists could not be loaded.' }; }
    }));
    setBankNote(results.find((r) => r.error)?.error ?? '');
    setLayouts(results.flatMap((r) => (r.json?.layouts ?? []).map((l: SavedLayout) => ({ ...l, classId: r.id }))));
    setBank(results.flatMap((r) => (r.json?.documents ?? []).map((d: SavedList) => ({ ...d, classId: r.id, className: nameOf(r.id) })))
      .sort((a: SavedList, b: SavedList) => b.updated_at.localeCompare(a.updated_at)));
  }, [nameOf]);

  useEffect(() => {
    for (const id of picked) if (!loaded[keyOf(id)] && !failed[keyOf(id)]) void loadStudents(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picked, term]);
  useEffect(() => { void loadSaved(picked); }, [picked, loadSaved]);
  const chooseTerm = (next: string) => {
    setTerm(next);
    // A class that did not run in that term has no list to print.
    setPicked((all) => all.filter((id) => { const c = allClasses.find((x) => x.id === id); return next ? !c?.termCounts || (c.termCounts[next] ?? 0) > 0 : !c?.away; }));
  };

  const students = useMemo(() => withoutSchoolInSection(people ?? picked.flatMap((id) => loaded[keyOf(id)] ?? [])), [people, picked, loaded, keyOf]);
  const offered = useMemo(() => (people ? columnsWithData(people) : classColumns(Boolean(then))), [people, then]);
  const knowsResult = offered.includes('result');
  const mixed = Boolean(people?.some((p) => p.kind && p.kind !== 'Student'));
  // Ready layouts that need a phone number are left out where the screen has none.
  const presets = LIST_PRESETS.filter((p) => !mixed && (!people || (!p.config.columns.includes('phone') && p.config.who !== 'no_phone') || offered.includes('phone')));
  const waiting = picked.some((id) => !loaded[keyOf(id)] && !failed[keyOf(id)]);
  const problems = picked.filter((id) => failed[keyOf(id)]);
  const grades = useMemo(() => [...new Set(students.map((s) => s.grade).filter(Boolean) as string[])].sort(compareClassNames), [students]);
  // A grade left over from another class would quietly empty the list.
  const active = useMemo(() => {
    const columns = config.columns.filter((c) => offered.includes(c));
    return { ...config, columns: columns.length ? columns : ['name' as const], grade: grades.includes(config.grade) ? config.grade : '' };
  }, [config, grades, offered]);
  const groups = useMemo(() => buildListGroups(students, active), [students, active]);
  const total = groups.reduce((n, g) => n + g.rows.length, 0);
  const noPhone = groups.reduce((n, g) => n + g.rows.filter((s) => !s.parent_phone).length, 0);

  // One school on the list is written once, under the heading.
  const school = useMemo(() => {
    const names = [...new Set(people ? people.map((p) => p.school_name ?? '') : picked.map((id) => allClasses.find((c) => c.id === id)?.schoolName ?? ''))];
    return names.length === 1 ? names[0] : '';
  }, [people, picked, allClasses]);
  const subtitle = useMemo(() => {
    if (people) return [active.grade, session === school ? '' : session].filter(Boolean).join(', ');
    const name = picked.length === 1 ? nameOf(picked[0]) : '';
    return [name ? `Section: ${school ? shortClass(name) : name}` : `${picked.length} sections`, active.grade, session].filter(Boolean).join(', ');
  }, [people, picked, nameOf, active.grade, session, school]);
  const html = useMemo(() => classListHtml(groups, active, {
    school, subtitle, origin: typeof window === 'undefined' ? '' : window.location.origin,
    printedOn: new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }),
  }), [groups, active, school, subtitle]);

  // Drawing thousands of rows on every tap is slow on a phone. The print has them all.
  const PREVIEW = 200;
  const shown = useMemo(() => {
    if (total <= PREVIEW) return html;
    let left = PREVIEW;
    const some = groups.flatMap((g) => { const rows = g.rows.slice(0, Math.max(0, left)); left -= rows.length; return rows.length ? [{ ...g, rows }] : []; });
    return classListHtml(some, active, { school, subtitle, origin: window.location.origin, printedOn: '' });
  }, [html, total, groups, active, school, subtitle]);

  const ready = !waiting && (total > 0 || active.spareRows > 0);
  const bankTitle = [active.title.trim() || 'Class list', active.grade, picked.length > 1 ? `${picked.length} sections` : '', session].filter(Boolean).join(' · ');
  const fileName = (title: string) => `${title}`.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').toLowerCase();

  /** The bank is kept per class, so names taken from another screen are not filed there. */
  const save = async (kind: 'layout' | 'document', quiet = false) => {
    if (!picked.length) return;
    try {
      await readJson(await fetch(`/api/classes/${picked[0]}/lists`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(kind === 'layout'
          ? { kind, title: active.title.trim() || 'My list', config: active }
          : { kind, title: bankTitle, config: active, html, count: total }),
      }), 'That could not be saved.');
      if (!quiet) toast.success(kind === 'layout' ? 'Layout saved. It is under "Your layouts".' : `Saved for ${nameOf(picked[0])}. It is under “Saved lists”.`);
      void loadSaved(picked);
    } catch (e) {
      if (quiet) toast.warning(`Not kept in Saved lists: ${e instanceof Error ? e.message : 'please try again.'}`);
      else toast.error(e instanceof Error ? e.message : 'That could not be saved.');
    }
  };

  const print = () => { printHtml(html); if (total) void save('document', true); };
  const pdf = async () => {
    setBusy(true);
    try { await downloadListPdf(html, `${fileName(bankTitle)}.pdf`); if (total) void save('document', true); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'The PDF could not be made.'); }
    finally { setBusy(false); }
  };
  const excel = () => {
    const url = URL.createObjectURL(new Blob([classListCsv(groups, active)], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url; a.download = `${fileName(bankTitle)}.csv`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const copy = async () => {
    const lines = groups.flatMap((g) => [...(g.label && groups.length > 1 ? ['', g.label] : []), ...g.rows.map((s, i) => `${i + 1}. ${active.columns.map((c) => listCell(s, c)).filter(Boolean).join(' - ')}`)]);
    try { await navigator.clipboard.writeText([active.title, school, subtitle, ...lines].filter((l, i) => i > 2 || l).join('\n')); toast.success('Copied. You can paste it in WhatsApp.'); }
    catch { toast.error('Your browser did not allow copying.'); }
  };

  /** Shows a saved list first. Printing and the PDF are then one press, with nothing left to load. */
  const openSaved = async (doc: SavedList) => {
    setBusy(true);
    try {
      const json = await readJson(await fetch(`/api/classes/${doc.classId}/lists?document=${doc.id}`, { cache: 'no-store' }), 'That list could not be opened.');
      setSeen({ doc, html: withRightHeadings(json.html) });
    } catch (e) { toast.error(e instanceof Error ? e.message : 'That list could not be opened.'); } finally { setBusy(false); }
  };
  const savedPdf = async () => {
    if (!seen) return;
    setBusy(true);
    try { await downloadListPdf(seen.html, `${fileName(seen.doc.title)}.pdf`); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'The PDF could not be made.'); } finally { setBusy(false); }
  };
  const remove = async (record: { id: string; classId: string; title: string }) => {
    if (!confirm(`Delete "${record.title}"? No student record is changed.`)) return;
    try {
      await readJson(await fetch(`/api/classes/${record.classId}/lists?record=${record.id}`, { method: 'DELETE' }), 'That could not be deleted.');
      setSeen(null);
      setBank((all) => all.filter((d) => d.id !== record.id));
      setLayouts((all) => all.filter((l) => l.id !== record.id));
    } catch (e) { toast.error(e instanceof Error ? e.message : 'That could not be deleted.'); }
  };

  const addBlank = () => {
    const names = blank.split(',').map((b) => b.trim()).filter(Boolean);
    if (names.length) set({ blanks: [...config.blanks, ...names].slice(0, 20) });
    setBlank('');
  };
  const move = (column: ListColumn) => {
    const at = config.columns.indexOf(column);
    if (at < 1) return;
    const next = [...config.columns];
    [next[at - 1], next[at]] = [next[at], next[at - 1]];
    set({ columns: next });
  };

  return (
    <Modal
      isOpen onClose={onClose} size="xl" title={people ? 'Print a list' : 'Print a class list'}
      footer={tab === 'make' ? (
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:justify-end">
          <button type="button" className={BTN} disabled={!ready || !total} onClick={() => void copy()}>Copy</button>
          <button type="button" className={BTN} disabled={!ready || !total} onClick={excel}>Excel</button>
          <button type="button" className={BTN} disabled={!ready || busy} onClick={() => void pdf()}>{busy ? 'Working…' : 'Download PDF'}</button>
          <button type="button" className="min-h-11 rounded-lg bg-primary px-6 text-sm font-bold text-primary-foreground disabled:opacity-50" disabled={!ready} onClick={print}>Print</button>
        </div>
      ) : seen ? (
        <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
          <button type="button" className={BTN} disabled={busy} onClick={() => void savedPdf()}>{busy ? 'Working…' : 'Download PDF'}</button>
          <button type="button" className="min-h-11 rounded-lg bg-primary px-6 text-sm font-bold text-primary-foreground" onClick={() => printHtml(seen.html)}>Print</button>
        </div>
      ) : undefined}
    >
      <div className="space-y-5">
        {!people && <div role="tablist" className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
          {([['make', 'Make a list'], ['bank', `Saved lists${bank.length ? ` (${bank.length})` : ''}`]] as const).map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => { setTab(id); setSeen(null); }}
              className={`min-h-10 rounded-md text-sm font-bold ${tab === id ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground'}`}>{label}</button>
          ))}
        </div>}

        {!people && terms.length > 0 && tab === 'make' && (
          <label className="block space-y-1 text-sm font-semibold text-foreground">Term
            <select className={INPUT} value={then?.id ?? ''} onChange={(e) => chooseTerm(e.target.value)}>
              <option value="">Now ({sessionNow})</option>
              {terms.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
            </select>
            {then && <span className="block text-xs font-normal text-muted-foreground">These are the learners who were in the class that term. Parent phone numbers are the latest ones.</span>}
          </label>
        )}

        {allClasses.length > 1 && !(tab === 'bank' && seen) && (
          <details open={picked.length === 0} className="rounded-lg border border-border">
            <summary className="min-h-11 cursor-pointer px-3 py-3 text-sm font-bold text-foreground">
              {picked.length === 0 ? 'Choose a class' : picked.length === 1 ? nameOf(picked[0]) : `${picked.length} classes`} <span className="font-normal text-muted-foreground">· tap to change</span>
            </summary>
            {classes.length > 6 && (
              <div className="flex flex-wrap gap-2 border-t border-border p-2">
                <input type="search" aria-label="Find a class or school" placeholder="Find a class or school" className={`${INPUT} min-w-0 flex-1 basis-48`} value={find} onChange={(e) => setFind(e.target.value)} />
                {listed.length > 0 && listed.some((c) => !picked.includes(c.id)) && (
                  <button type="button" className={BTN} onClick={() => setPicked((all) => [...new Set([...all, ...listed.map((c) => c.id)])])}>{find.trim() ? `Choose these ${listed.length}` : `Choose all ${listed.length}`}</button>
                )}
                {picked.length > 0 && <button type="button" className={BTN} onClick={() => setPicked([])}>Clear</button>}
              </div>
            )}
            <div className="grid max-h-56 gap-1 overflow-y-auto border-t border-border p-2 sm:grid-cols-2">
              {!listed.length && <p className="p-2 text-sm text-muted-foreground">No class matches.</p>}
              {listed.map((c) => (
                <label key={c.id} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2 text-sm text-foreground hover:bg-muted">
                  <input type="checkbox" className="h-5 w-5" checked={picked.includes(c.id)}
                    onChange={() => setPicked((all) => (all.includes(c.id) ? all.filter((x) => x !== c.id) : [...all, c.id]))} />
                  <span className="min-w-0"><span className="block truncate">{c.name}</span>{c.schoolName && <span className="block truncate text-xs text-muted-foreground">{c.schoolName}</span>}</span>
                </label>
              ))}
            </div>
          </details>
        )}

        {tab === 'bank' && seen ? (
          <div className="space-y-3">
            <button type="button" className="min-h-11 text-sm font-bold text-primary" onClick={() => setSeen(null)}>‹ All saved lists</button>
            <div>
              <p className="font-bold text-foreground">{seen.doc.title}</p>
              <p className="text-sm text-muted-foreground">{seen.doc.className}, {seen.doc.count} learners, saved {new Date(seen.doc.updated_at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</p>
            </div>
            <ScaledIframePreview html={seen.html} label="Saved list" minHeight={400} />
            <div className="flex flex-wrap gap-x-6">
              <button type="button" className="min-h-11 text-sm font-semibold text-primary underline underline-offset-4" onClick={() => { setConfig(normalizeListConfig(seen.doc.config)); setPicked((all) => (all.includes(seen.doc.classId) ? all : [...all, seen.doc.classId])); setTab('make'); setSeen(null); }}>Make it again with today’s names</button>
              <button type="button" className="min-h-11 text-sm font-semibold text-rose-700 dark:text-rose-300" onClick={() => void remove(seen.doc)}>Delete</button>
            </div>
          </div>
        ) : tab === 'bank' ? (
          <div className="space-y-2">
            {bankNote && <p role="alert" className="text-sm text-amber-700 dark:text-amber-300">{bankNote}</p>}
            {!bank.length && !bankNote && <p className="py-6 text-center text-sm text-muted-foreground">{picked.length ? 'No saved lists yet. Every list you print or download is kept here.' : 'Choose a class to see its saved lists.'}</p>}
            {bank.map((d) => (
              <button key={d.id} type="button" disabled={busy} onClick={() => void openSaved(d)} className="flex min-h-14 w-full items-center justify-between gap-3 rounded-lg border border-border p-3 text-left hover:border-primary/50 disabled:opacity-50">
                <span className="min-w-0">
                  <span className="block break-words text-sm font-bold text-foreground">{d.title}</span>
                  <span className="block text-sm text-muted-foreground">{picked.length > 1 ? `${d.className}, ` : ''}{d.count} learners, {new Date(d.updated_at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</span>
                </span>
                <span className="shrink-0 text-sm font-bold text-primary">See</span>
              </button>
            ))}
          </div>
        ) : (
          <>
            {presets.length > 0 && <div className="flex flex-wrap gap-2">
              {presets.map((p) => (
                <button key={p.id} type="button" onClick={() => setConfig(people && p.config.who === 'this_session' ? { ...p.config, who: 'everyone' } : p.config)} aria-pressed={config.title === p.config.title}
                  className={`${CHIP} ${config.title === p.config.title ? ON : OFF}`}>{p.label}</button>
              ))}
            </div>}
            {layouts.length > 0 && (
              <div className="space-y-2">
                <p className="text-sm font-bold text-foreground">Your layouts</p>
                <div className="flex flex-wrap gap-2">
                  {layouts.map((l) => (
                    <span key={l.id} className="inline-flex items-center rounded-lg border border-border bg-card">
                      <button type="button" className="min-h-10 px-3 text-sm font-semibold text-foreground" onClick={() => setConfig(l.config)}>{l.title}</button>
                      <button type="button" aria-label={`Delete layout ${l.title}`} className="min-h-10 border-l border-border px-3 text-muted-foreground" onClick={() => void remove(l)}>×</button>
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:items-start">
            <div className="min-w-0 space-y-2 lg:order-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p aria-live="polite" className="text-sm text-muted-foreground">
                  {!people && !picked.length ? 'Choose a class first.' : waiting ? 'Loading learners…' : `${total} ${mixed ? 'people' : total === 1 ? 'learner' : 'learners'}${total > PREVIEW ? `. The first ${PREVIEW} are shown here, and all of them print` : ''}${active.columns.includes('phone') && noPhone ? ` · ${noPhone} without a parent phone` : ''}`}
                </p>
                {!people && <button type="button" className="min-h-10 text-sm font-bold text-primary disabled:opacity-50" disabled={!picked.length} onClick={() => void save('layout')}>Save this layout</button>}
              </div>
              {detailNote === 'failed' && <p role="alert" className="text-sm text-amber-900 dark:text-amber-300">Parent phones and some other details could not be loaded. <button type="button" className="font-bold text-primary" onClick={() => void loadDetails()}>Try again</button></p>}
              {problems.map((id) => (
                <p key={id} role="alert" className="text-sm text-rose-600 dark:text-rose-400">
                  {nameOf(id)}: {failed[keyOf(id)]} <button type="button" className="font-bold text-primary" onClick={() => void loadStudents(id)}>Try again</button>
                </p>
              ))}
              {ready && <ScaledIframePreview html={shown} label="List preview" minHeight={400} />}
            </div>

            <div className="min-w-0 space-y-5">
            <button type="button" aria-expanded={more} onClick={() => setMore((v) => !v)} className={`${BTN} w-full lg:hidden`}>{more ? 'Close the choices' : 'Change what is on the list'}</button>
            <div className={`space-y-5 lg:block ${more ? '' : 'hidden'}`}>
            <fieldset className="space-y-2">
              <legend className="text-sm font-bold text-foreground">What to show</legend>
              <div className="flex flex-wrap gap-2">
                {offered.map((c) => {
                  const on = config.columns.includes(c);
                  return (
                    <button key={c} type="button" aria-pressed={on} className={`${CHIP} ${on ? ON : OFF}`}
                      onClick={() => { if (!on) set({ columns: [...config.columns, c] }); else if (config.columns.length > 1) set({ columns: config.columns.filter((x) => x !== c) }); }}>
                      {on ? '✓ ' : ''}{LIST_COLUMNS[c]}
                    </button>
                  );
                })}
              </div>
              {config.columns.length > 1 && (
                <p className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
                  <span>Order (tap to move left):</span>
                  {config.columns.map((c) => <button key={c} type="button" onClick={() => move(c)} className="min-h-8 rounded border border-border px-2 text-foreground">{LIST_COLUMNS[c]}</button>)}
                </p>
              )}
            </fieldset>

            <div className="space-y-2">
              <label htmlFor="list-blank" className="text-sm font-bold text-foreground">Empty columns to write in</label>
              <div className="flex gap-2">
                <input id="list-blank" className={INPUT} value={blank} placeholder="Signature, Amount paid" onChange={(e) => setBlank(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addBlank(); } }} />
                <button type="button" className={BTN} disabled={!blank.trim()} onClick={addBlank}>Add</button>
              </div>
              {config.blanks.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {config.blanks.map((b, i) => (
                    <button key={`${b}-${i}`} type="button" aria-label={`Remove column ${b}`} className={`${CHIP} ${ON}`} onClick={() => set({ blanks: config.blanks.filter((_, x) => x !== i) })}>{b} ×</button>
                  ))}
                </div>
              )}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-sm font-semibold text-foreground">Heading
                <input className={INPUT} value={config.title} maxLength={120} onChange={(e) => set({ title: e.target.value })} />
              </label>
              <label className="space-y-1 text-sm font-semibold text-foreground">Who is on it
                <select className={INPUT} value={config.who} onChange={(e) => set({ who: e.target.value as ListConfig['who'] })}>
                  {people ? <><option value="everyone">Everyone shown on the screen</option>{offered.includes('phone') && <><option value="with_phone">Only with a parent phone</option><option value="no_phone">Only with no parent phone</option></>}</> : (
                    <>
                      <option value="this_session">{then ? 'Learners of that term' : <>This session&apos;s learners</>}</option>
                      <option value="everyone">{then ? 'Also those who left that term' : 'Everyone on the class list'}</option>
                      <option value="with_phone">Only with a parent phone</option>
                      <option value="no_phone">Only with no parent phone</option>
                    </>
                  )}
                  {knowsResult && (
                    <>
                      <option value="has_result">Only with a report</option>
                      <option value="published">Only published reports</option>
                      <option value="draft">Only draft reports</option>
                      <option value="no_result">Only with no report</option>
                    </>
                  )}
                </select>
              </label>
              <label className="space-y-1 text-sm font-semibold text-foreground">Class
                <select className={INPUT} value={active.grade} onChange={(e) => set({ grade: e.target.value })}>
                  <option value="">All classes</option>
                  {grades.map((g) => <option key={g}>{g}</option>)}
                </select>
              </label>
              <label className="space-y-1 text-sm font-semibold text-foreground">Order
                <select className={INPUT} value={config.sort} onChange={(e) => set({ sort: e.target.value as ListConfig['sort'] })}>
                  {people && <option value="screen">As on the screen</option>}
                  <option value="name">A to Z</option><option value="grade">Class, then A to Z</option><option value="class">Section, then A to Z</option>
                </select>
              </label>
              <label className="space-y-1 text-sm font-semibold text-foreground">Separate by
                <select className={INPUT} value={config.group} onChange={(e) => set({ group: e.target.value as ListConfig['group'] })}>
                  <option value="none">One list</option><option value="grade">Class</option><option value="class">Section</option><option value="school">School</option>
                </select>
              </label>
              <label className="space-y-1 text-sm font-semibold text-foreground">Paper
                <select className={INPUT} value={config.paper} onChange={(e) => set({ paper: e.target.value as ListConfig['paper'] })}>
                  <option value="auto">Fit automatically</option><option value="portrait">Upright</option><option value="landscape">Sideways</option>
                </select>
              </label>
              <label className="space-y-1 text-sm font-semibold text-foreground">Extra empty lines
                <input type="number" min={0} max={60} className={INPUT} value={config.spareRows} onChange={(e) => set({ spareRows: Math.max(0, Math.min(60, Number(e.target.value) || 0)) })} />
              </label>
              <label className="flex min-h-11 items-center gap-3 text-sm font-semibold text-foreground sm:self-end">
                <input type="checkbox" className="h-5 w-5" checked={config.signatures} onChange={(e) => set({ signatures: e.target.checked })} /> Places to sign
              </label>
            </div>
            </div>
            </div>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
