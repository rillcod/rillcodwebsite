'use client';

import { countHere, hereOf, WhoIsHere, type HereFilter } from '@/components/people/WhoIsHere';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/auth-context';
import { roleHasCapability } from '@/lib/auth/capabilities';
import { fetchActionJson, friendlyActionError } from '@/lib/async-timeout';
import { PeopleTabs } from '@/components/people/PeopleTabs';
import { LOGIN_WORD, MAIN_BUTTON, PLAIN_BUTTON, PeopleList, PeopleTools, type PeopleFilter } from '@/components/people/PeopleList';
import { PersonPanel, type Person } from '@/components/people/PersonPanel';
import { SendLogin, type SendAction } from '@/components/people/SendLogin';
import { AddAccount, ChoosePassword, EditAccount } from '@/components/people/AccountWindows';
import { PutRight } from '@/components/people/PutRight';
import { ClassListMaker } from '@/components/classes/ClassListMaker';
import { compareClassNames } from '@/lib/cards/exportRoster';
import { cardPreviewPage } from '@/lib/cards/preview-page';
import { fetchCardConfig, buildBulkPrintHtml, openPrintWindow, type CardFieldConfig, type CardHolder } from '@/lib/cards/printCard';
import { loginText } from '@/lib/people/login-share';
import { matchesPerson } from '@/lib/people/search';
import { resultWord, type ListStudent } from '@/lib/classes/class-list';
import type { Person as TermPerson } from '@/lib/accountability/types';
import ParentReachOutModal from '@/components/accountability/ParentReachOutModal';
import QuickClassPlacementModal from '@/components/accountability/QuickClassPlacementModal';

type Batch = { id: string; label: string };
type SortKey = 'registered' | 'name' | 'school' | 'klass' | 'type' | 'login' | 'batch';
/** The four boxes on top and the filter below them are the same choice. */
const FAMILY_OF: Record<HereFilter, FamilyFilter> = { here: 'current_term', check: 'old_term', left: 'gone', all: 'all' };
const HERE_OF: Partial<Record<FamilyFilter, HereFilter>> = { current_term: 'here', old_term: 'check', gone: 'left' };
type FamilyFilter = 'all' | 'current_term' | 'old_term' | 'gone' | 'linked' | 'unlinked' | 'siblings' | 'qr_claim' | 'consent_form';

const SORTS = [
  { value: 'registered:desc', label: 'Newest first' }, { value: 'registered:asc', label: 'Oldest first' }, { value: 'name:asc', label: 'Name, A to Z' },
  { value: 'school:asc', label: 'School' }, { value: 'klass:asc', label: 'Class' }, { value: 'type:asc', label: 'Kind of person' }, { value: 'login:asc', label: 'Login' }, { value: 'batch:asc', label: 'Registration list' },
];
const LOGIN_CHOICES = [
  { value: 'on', label: LOGIN_WORD.on }, { value: 'none', label: LOGIN_WORD.none }, { value: 'off', label: LOGIN_WORD.off }, { value: 'mail_failed', label: 'Login email failed' },
];
const ENROLMENT = [
  { value: 'school', label: 'Partner school' }, { value: 'in_person', label: 'In person' }, { value: 'online', label: 'Online' }, { value: 'special', label: 'Special programme' },
];
/** What each learner has, or still lacks, this term. Counted by Accountability, so both pages give the same answer. */
const TERM_CHOICES: Array<{ value: string; label: string; has: (p: TermPerson) => boolean }> = [
  { value: 'published', label: 'Result published', has: (p) => resultWord(p.reports_published, p.reports_draft) === 'Published' },
  { value: 'draft', label: 'Result written, not published', has: (p) => resultWord(p.reports_published, p.reports_draft) === 'Draft' },
  { value: 'no_result', label: 'No result this term', has: (p) => resultWord(p.reports_published, p.reports_draft) === 'None' },
  { value: 'no_class', label: 'Not in a class', has: (p) => !p.class_id && !p.class_from_roster },
  { value: 'no_contact', label: 'No way to reach a parent', has: (p) => !p.has_parent_contact && !p.has_parent_email },
  { value: 'no_phone', label: 'No parent phone number', has: (p) => !p.has_parent_contact },
  { value: 'no_email', label: 'No parent email', has: (p) => !p.has_parent_email },
  { value: 'class_mismatch', label: 'Wrong class on their account', has: (p) => Boolean(p.flags?.includes('class_mismatch')) },
];
/** Links from before the pages were joined still open on the right people. */
const OLD_LOGIN: Record<string, string> = { not_activated: 'none', activated: 'on' };

const fmtDate = (value?: string | null) => (value ? new Date(value).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
const choices = (list: string[]) => list.map((value) => ({ value, label: value }));
const keyOf = (row: { type: string; id: string }) => `${row.type}:${row.id}`;
const hasLogin = (row: Person) => row.type === 'Student' && (row.login === 'on' || row.login === 'off');
const KIND: Record<string, string> = { Student: 'Learners', Parent: 'Parents', Teacher: 'Teachers', School: 'Schools', Admin: 'Office', Lead: 'Asked to join, no account yet', Prospect: 'Enquiries, no account yet' };
const loginMatches = (row: Person, wanted: string) => wanted === 'all' || (wanted === 'mail_failed' ? row.mail === 'failed' : row.login === wanted);

export default function RecordsPage() {
  const { profile, loading: authLoading } = useAuth();
  const searchParams = useSearchParams();
  const mayOpen = roleHasCapability(profile?.role, 'view_records');
  const seesPasswords = roleHasCapability(profile?.role, 'view_registration_credentials');
  const admin = roleHasCapability(profile?.role, 'manage_users');

  const seesTerm = roleHasCapability(profile?.role, 'view_accountability');

  const [rows, setRows] = useState<Person[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');

  // The address keeps the search and filters, so Back returns to the same list.
  const [q, setQ] = useState(() => searchParams.get('q') ?? searchParams.get('search') ?? '');
  const [fType, setFType] = useState(() => searchParams.get('type') ?? 'all');
  const [fLogin, setFLogin] = useState(() => searchParams.get('login') ?? OLD_LOGIN[searchParams.get('filter') ?? ''] ?? 'all');
  const [fSchool, setFSchool] = useState(() => searchParams.get('school') ?? 'all');
  const [fClass, setFClass] = useState(() => searchParams.get('grade') ?? 'all');
  const [fSource, setFSource] = useState(() => searchParams.get('source') ?? 'all');
  const [fStatus, setFStatus] = useState(() => searchParams.get('status') ?? 'all');
  const [fFamily, setFFamily] = useState<FamilyFilter>(() => (searchParams.get('family') as FamilyFilter) || 'all');
  const [fEnrolment, setFEnrolment] = useState(() => searchParams.get('enrolment') ?? 'all');
  const [fBatch, setFBatch] = useState(() => searchParams.get('batch') ?? 'all');
  const [fTerm, setFTerm] = useState(() => (seesTerm ? searchParams.get('term') ?? 'all' : 'all'));
  /** This term's facts for each learner. Read only when somebody asks a question about the term. */
  const [termFacts, setTermFacts] = useState<Map<string, TermPerson> | null>(null);
  const [termErr, setTermErr] = useState('');
  const [writing, setWriting] = useState(false);
  const [placing, setPlacing] = useState(false);
  const [sort, setSort] = useState('registered:desc');
  const [page, setPage] = useState(1);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [copied, setCopied] = useState('');

  /** Saved passwords by learner. Asked for only when someone wants to see or print one. */
  const [passwords, setPasswords] = useState<Map<string, string | null> | null>(null);
  const passwordsLoading = useRef<Promise<Map<string, string | null> | null> | null>(null);
  const [showPw, setShowPw] = useState(false);

  const [openKey, setOpenKey] = useState('');
  const [shownFor, setShownFor] = useState('');
  const [send, setSend] = useState<SendAction | null>(null);
  /** A login was just made or changed, so the list is read again once its window closes. */
  const changed = useRef(false);
  const [editing, setEditing] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const [busy, setBusy] = useState('');

  useEffect(() => {
    const params = new URLSearchParams();
    if (q.trim()) params.set('q', q.trim());
    for (const [key, value] of [['type', fType], ['login', fLogin], ['school', fSchool], ['grade', fClass], ['source', fSource], ['status', fStatus], ['family', fFamily], ['enrolment', fEnrolment], ['batch', fBatch], ['term', fTerm]] as const) if (value !== 'all') params.set(key, value);
    const qs = params.toString();
    const targetUrl = `/dashboard/records${qs ? `?${qs}` : ''}`;
    if (`${window.location.pathname}${window.location.search}` !== targetUrl) window.history.replaceState(null, '', targetUrl);
  }, [q, fType, fLogin, fSchool, fClass, fSource, fStatus, fFamily, fEnrolment, fBatch]);

  const load = useCallback(async () => {
    if (authLoading || !mayOpen) return;
    setLoading(true);
    setErr('');
    try {
      const { response, data } = await fetchActionJson<{ records: Person[]; batches?: Batch[]; error?: string }>(
        '/api/records', { cache: 'no-store' }, 'The list is taking longer than expected. Please try again.', 30_000,
      );
      if (!response.ok || !Array.isArray(data.records)) throw new Error(data.error || 'The list could not be loaded.');
      setRows(data.records);
      setBatches(data.batches ?? []);
    } catch (e) {
      setErr(friendlyActionError(e, 'The list could not be loaded. Please try again.'));
    } finally {
      setLoading(false);
    }
  }, [authLoading, mayOpen]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the server once, then sets what it said
  useEffect(() => { void load(); }, [load]);

  const readTerm = useCallback(async () => {
    setTermErr('');
    try {
      const { response, data } = await fetchActionJson<{ people: TermPerson[]; error?: string }>('/api/admin/accountability', { cache: 'no-store' }, 'This term is taking longer than expected. Please try again.', 60_000);
      if (!response.ok || !Array.isArray(data.people)) throw new Error(data.error || 'This term could not be read.');
      setTermFacts(new Map(data.people.map((p) => [p.id, p])));
    } catch (e) { setTermErr(friendlyActionError(e, 'This term could not be read. Please try again.')); }
  }, []);
  const needsTerm = seesTerm && fTerm !== 'all' && !termFacts;
  // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the server once, then sets what it said
  useEffect(() => { if (needsTerm) void readTerm(); }, [needsTerm, readTerm]);

  /** The saved passwords, read once. Null when they could not be read; the reader is told. */
  function readPasswords(): Promise<Map<string, string | null> | null> {
    if (!seesPasswords) return Promise.resolve(null);
    if (passwords) return Promise.resolve(passwords);
    passwordsLoading.current ??= (async () => {
      try {
        const { response, data } = await fetchActionJson<{ registrations: Array<{ portalUserId?: string | null; password: string | null }>; error?: string }>(
          '/api/records/registrations', { cache: 'no-store' }, 'The passwords are taking longer than expected. Please try again.', 30_000,
        );
        if (!response.ok || !Array.isArray(data.registrations)) throw new Error(data.error || 'The passwords could not be loaded.');
        const map = new Map<string, string | null>();
        // Newest first, so the first one found is the one that works.
        for (const r of data.registrations) if (r.portalUserId && !map.get(r.portalUserId)) map.set(r.portalUserId, r.password);
        setPasswords(map);
        return map;
      } catch (error) {
        toast.error(friendlyActionError(error, 'The passwords could not be loaded. Please try again.'));
        return null;
      } finally {
        passwordsLoading.current = null;
      }
    })();
    return passwordsLoading.current;
  }
  const keepPassword = (id: string, password: string) => setPasswords((map) => (map ? new Map(map).set(id, password) : map));
  async function toggleShow() {
    if (showPw) { setShowPw(false); return; }
    setBusy('show');
    if (await readPasswords()) setShowPw(true);
    setBusy('');
  }

  const typeCounts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const r of rows) c[r.type] = (c[r.type] || 0) + 1;
    return c;
  }, [rows]);
  const loginCounts = useMemo(() => Object.fromEntries(LOGIN_CHOICES.map(({ value }) => [value, rows.filter((r) => loginMatches(r, value)).length])), [rows]);
  const inFamily = useCallback((r: Person, wanted: FamilyFilter) => {
    const learner = r.type === 'Student';
    if (wanted === 'current_term') return learner && r.sessionStatus === 'confirmed_current';
    if (wanted === 'old_term') return learner && r.sessionStatus === 'carryover_unconfirmed';
    if (wanted === 'gone') return learner && hereOf(r) === 'left';
    if (wanted === 'linked') return learner && Boolean(r.parentLinked);
    if (wanted === 'unlinked') return learner && !r.parentLinked;
    if (wanted === 'siblings') return (['Student', 'Lead'].includes(r.type) && (r.siblingCount ?? 0) >= 1) || (r.type === 'Parent' && (r.familyChildren?.length ?? 0) >= 2);
    if (wanted === 'qr_claim') return r.source === 'QR Claim';
    if (wanted === 'consent_form') return r.source === 'Consent form';
    return true;
  }, []);
  const batchLabel = useMemo(() => new Map(batches.map((b) => [b.id, b.label])), [batches]);

  const filtered = useMemo(() => {
    const [key, dir] = sort.split(':') as [SortKey, string];
    const val = (r: Person) => (key === 'batch' ? batchLabel.get(r.batches?.[0] ?? '') : r[key]) || '';
    // Someone with no account is an enquiry. The office meets them by looking for them, not in the list of accounts.
    const asked = !admin || Boolean(q.trim()) || [fType, fStatus, fSource, fFamily].some((value) => value !== 'all');
    const termAsked = seesTerm ? TERM_CHOICES.find((c) => c.value === fTerm) : undefined;
    return rows.filter((r) => (asked || Boolean(r.login)) && (!q.trim() || matchesPerson([r.name, r.email, r.phone, r.accountPhone, r.rcCode, r.school, r.klass, r.parentName, r.parentEmail, ...(r.batches ?? []).map((id) => batchLabel.get(id)), ...(r.siblingNames ?? []), ...(r.familyChildren ?? [])], q))
      && (!termAsked || (r.type === 'Student' && Boolean(termFacts?.get(r.id)) && termAsked.has(termFacts!.get(r.id)!)))
      && inFamily(r, fFamily) && loginMatches(r, fLogin)
      && (fType === 'all' || r.type === fType) && (fSchool === 'all' || (fSchool === 'none' ? !r.school : r.school === fSchool)) && (fClass === 'all' || r.klass === fClass)
      && (fSource === 'all' || r.source === fSource) && (fStatus === 'all' || r.status === fStatus)
      && (fEnrolment === 'all' || r.enrolment === fEnrolment) && (fBatch === 'all' || Boolean(r.batches?.includes(fBatch)))).sort((a, b) => {
      const cmp = key === 'klass' ? compareClassNames(val(a), val(b)) : val(a).localeCompare(val(b), undefined, { numeric: true, sensitivity: 'base' });
      return dir === 'asc' ? cmp : -cmp;
    });
  }, [rows, admin, q, sort, batchLabel, inFamily, fFamily, fLogin, fType, fSchool, fClass, fSource, fStatus, fEnrolment, fBatch, seesTerm, fTerm, termFacts]);

  const { visibleRecords, currentPage, pageCount } = cardPreviewPage(filtered, page);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- a new list starts at its first page
  useEffect(() => { setPage(1); }, [q, sort, fFamily, fLogin, fType, fSchool, fClass, fSource, fStatus, fEnrolment, fBatch, fTerm]);
  const chosen = filtered.filter((row) => picked.has(keyOf(row)));
  const allPicked = filtered.length > 0 && chosen.length === filtered.length;
  const working = chosen.length ? chosen : filtered;
  const waiting = filtered.filter((r) => r.login === 'none' && r.studentRowId);
  const open = rows.find((r) => keyOf(r) === openKey) ?? null;

  const pick = (row: { type: string; id: string }) => setPicked((now) => { const next = new Set(now); const key = keyOf(row); if (!next.delete(key)) next.add(key); return next; });
  const pickAll = () => setPicked((now) => { const next = new Set(now); for (const row of filtered) if (allPicked) next.delete(keyOf(row)); else next.add(keyOf(row)); return next; });
  async function copy(text: string, said = 'Copied', id = '') {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(said);
      if (id) { setCopied(id); setTimeout(() => setCopied(''), 1400); }
    } catch {
      toast.error('Could not copy. Press and hold the text instead.');
    }
  }
  function clearAll() {
    setQ('');
    for (const set of [setFType, setFLogin, setFSchool, setFClass, setFSource, setFStatus, setFEnrolment, setFBatch, setFTerm]) set('all');
    setFFamily('all');
  }

  async function remove(person: { id: string; name?: string | null; email?: string | null }): Promise<boolean> {
    if (!confirm(`Remove ${person.name || person.email || 'this account'}? They can no longer log in. Their results, payments and history are kept.`)) return false;
    try {
      const res = await fetch(`/api/portal-users/${person.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ is_active: false, is_deleted: true }) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'They could not be removed.');
      setRows((now) => now.filter((r) => r.id !== person.id));
      setOpenKey('');
      toast.success('Removed. Their records are kept.');
      return true;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'They could not be removed.');
      return false;
    }
  }

  /** One after another, so the mail and WhatsApp limits still hold. */
  async function sendMany(people: Person[], question: string, name: string) {
    const ready = people.filter((r) => r.studentRowId);
    if (!ready.length) { toast.info('Pick learners first. Logins are sent for learners.'); return; }
    if (!confirm(question)) return;
    const missed: string[] = [];
    for (const [at, r] of ready.entries()) {
      setBusy(`${name}:${at + 1} of ${ready.length}`);
      try {
        const res = await fetch('/api/students/activate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ studentId: r.studentRowId, forceResend: r.login !== 'none' }) });
        if (!res.ok) missed.push(r.name);
      } catch { missed.push(r.name); }
    }
    setBusy('');
    setPicked(new Set());
    setPasswords(null);
    setShowPw(false);
    const sent = ready.length - missed.length;
    if (sent) toast.success(`Sent for ${sent} learner${sent === 1 ? '' : 's'}.`);
    if (missed.length) toast.error(`Not sent for: ${missed.slice(0, 8).join(', ')}${missed.length > 8 ? ` and ${missed.length - 8} more` : ''}.`, { duration: 12_000 });
    await load();
  }

  const listPeople = (): ListStudent[] => working.map((r) => ({
    id: r.id, full_name: r.name, kind: r.type, rc: r.rcCode || null, email: r.email || null, contact: r.phone || r.email || null,
    school_name: r.school || null, class_name: r.klass || null, programme: r.program || null, status: r.login ? LOGIN_WORD[r.login] : r.status || null, registered: r.registered ? fmtDate(r.registered) : null,
    ...(termFacts?.get(r.id) && r.type === 'Student' ? { result: resultWord(termFacts.get(r.id)!.reports_published, termFacts.get(r.id)!.reports_draft) } : {}),
    parent_name: r.parentName ?? null, parent_email: r.parentEmail ?? null, source: r.source && r.source !== '—' ? r.source : null, batch: batchLabel.get(r.batches?.[0] ?? '') ?? null,
    family: r.type === 'Student' ? (r.parentLinked ? r.parentName || 'Parent linked' : 'No parent linked') : r.type === 'Parent' && r.familyChildren?.length ? r.familyChildren.join(', ') : null,
  }));

  /** Names with their passwords, to hand out. Kept apart from the ordinary list, which never holds one. */
  async function passwordList(save: boolean) {
    const people = working.filter(hasLogin);
    if (!people.length) { toast.info('There are no learner logins in this list.'); return; }
    const preview = save ? null : window.open('', '_blank');
    if (!save && !preview) { toast.error('Your browser stopped the print page. Allow pop-ups, or use Save as PDF.'); return; }
    if (preview) preview.document.body.textContent = 'Getting the list ready...';
    setBusy('list');
    try {
      const saved = await readPasswords();
      if (!saved) { preview?.close(); return; }
      const { createRecordsPdf } = await import('@/lib/records/print-pdf');
      const doc = await createRecordsPdf({
        title: 'Learner logins', sortLabel: `Order: ${SORTS.find((s) => s.value === sort)?.label ?? ''}`,
        columns: ['#', 'Name', 'Card code', 'Login email', 'Password', 'Class', 'School', 'Login', 'Registered'],
        rows: people.map((r, i) => [i + 1, r.name, r.rcCode || '', r.email, saved.get(r.id) || 'Not saved', r.klass, r.school, r.login ? LOGIN_WORD[r.login] : '', fmtDate(r.registered)]),
      });
      if (preview) {
        doc.autoPrint();
        const url = URL.createObjectURL(doc.output('blob'));
        preview.location.replace(url);
        setTimeout(() => URL.revokeObjectURL(url), 300_000);
      } else doc.save(`logins-${new Date().toISOString().slice(0, 10)}.pdf`);
    } catch (error) {
      preview?.close();
      toast.error(friendlyActionError(error, 'The list could not be made. Please try again.'));
    } finally {
      setBusy('');
    }
  }

  async function printCards(people: Person[]) {
    const ready = people.filter((r) => hasLogin(r) && r.rcCode);
    if (!ready.length) { toast.info('Cards are for learners who have a login.'); return; }
    if (new Set(ready.map((r) => r.rcCode)).size !== ready.length) { toast.error('Two of these learners have the same card code. Print fewer at a time and tell the office.'); return; }
    const preview = window.open('', '_blank');
    if (!preview) { toast.error('Allow pop-ups to print cards.'); return; }
    preview.document.body.textContent = 'Getting your cards ready...';
    try {
      const saved = await readPasswords();
      if (!saved) { preview.close(); return; }
      const cfg = await fetchCardConfig('student');
      const fields: CardFieldConfig[] = ['email', 'password', 'studentId', 'qr', 'school', 'className', 'section'].map((key) => ({ key, visible: true, label: cfg.fields?.find((f) => f.key === key)?.label }));
      const holders: CardHolder[] = ready.map((r) => ({
        id: r.id, full_name: r.name, email: r.email || null, school_name: r.school || 'Rillcod Technologies', grade: r.klass || null, section_class: null, card_code: r.rcCode || null, temp_password: saved.get(r.id) || null,
      }));
      const html = await buildBulkPrintHtml(holders, { ...cfg, fields }, window.location.origin, {
        qrHint: 'Scan or type code at rillcod.com/result-check', preserveOrder: true,
        onProgress: (done, total) => {
          if (preview.closed) throw new Error('Print cancelled');
          preview.document.body.textContent = done < total ? `Getting cards ready: ${done} of ${total}. Please keep this page open.` : 'Cards ready. Arranging the pages...';
        },
      });
      openPrintWindow(html, preview);
    } catch (error) {
      if (preview.closed) return;
      preview.close();
      toast.error(friendlyActionError(error, 'The cards could not be made. Please try again.'));
    }
  }

  useEffect(() => {
    const onPrintShortcut = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'p' && filtered.length) {
        event.preventDefault();
        setListOpen(true);
      }
    };
    window.addEventListener('keydown', onPrintShortcut);
    return () => window.removeEventListener('keydown', onPrintShortcut);
  }, [filtered.length]);

  if (authLoading || (loading && rows.length === 0)) {
    return <div className="flex h-[60dvh] items-center justify-center"><div className="h-10 w-10 animate-spin rounded-full border-4 border-violet-500 border-t-transparent" /></div>;
  }
  if (!mayOpen) return <div className="p-8 text-center text-muted-foreground">You cannot open this page.</div>;

  const uniq = (key: 'school' | 'klass' | 'source' | 'status', from = rows) => [...new Set(from.map((r) => r[key]).filter((v) => v && v !== '—'))].sort();
  const counted = (list: Array<{ value: string; label: string }>, count: (value: string) => number, now: string) => list.map((c) => ({ ...c, n: count(c.value) })).filter((c) => c.n > 0 || c.value === now).map((c) => ({ value: c.value, label: `${c.label} (${c.n})` }));
  const filters: PeopleFilter[] = [
    { key: 'type', label: 'Whose account', value: fType, choices: Object.keys(KIND).filter((kind) => typeCounts[kind] || kind === fType).map((kind) => ({ value: kind, label: `${KIND[kind]} (${typeCounts[kind] ?? 0})` })), onChange: setFType },
    { key: 'login', label: 'Login', value: fLogin, choices: counted(LOGIN_CHOICES, (value) => loginCounts[value], fLogin), onChange: setFLogin },
    { key: 'school', label: 'School', value: fSchool, choices: [...choices(uniq('school')), ...(fSchool === 'none' || rows.some((r) => !r.school && r.login) ? [{ value: 'none', label: 'No school' }] : [])], onChange: setFSchool },
    { key: 'class', label: 'Class', value: fClass, choices: choices(uniq('klass').sort(compareClassNames)), onChange: setFClass },
    { key: 'family', label: 'Term and family', value: fFamily, onChange: (value) => setFFamily(value as FamilyFilter), choices: counted([
      { value: 'current_term', label: 'Here this year' }, { value: 'old_term', label: 'Not checked yet' }, { value: 'gone', label: 'Left' }, { value: 'linked', label: 'Parent linked' }, { value: 'unlinked', label: 'No parent linked' },
      { value: 'siblings', label: 'Has brothers or sisters' }, { value: 'qr_claim', label: 'Parent joined by code' }, { value: 'consent_form', label: 'From a consent form' },
    ], (value) => rows.filter((r) => inFamily(r, value as FamilyFilter)).length, fFamily) },
    ...(seesTerm ? [{ key: 'term', label: 'Results and what is missing', value: fTerm, onChange: setFTerm,
      choices: TERM_CHOICES.map(({ value, label, has }) => ({ value, label: termFacts ? `${label} (${rows.filter((r) => r.type === 'Student' && inFamily(r, fFamily) && termFacts.get(r.id) && has(termFacts.get(r.id)!)).length})` : label })) }] : []),
    { key: 'batch', label: 'Registration list', value: fBatch, choices: batches.map((b) => ({ value: b.id, label: b.label })), onChange: setFBatch },
    { key: 'enrolment', label: 'Kind of enrolment', value: fEnrolment, choices: counted(ENROLMENT, (value) => rows.filter((r) => r.enrolment === value).length, fEnrolment), onChange: setFEnrolment },
    { key: 'source', label: 'Where they came from', value: fSource, choices: choices(uniq('source')), onChange: setFSource },
    { key: 'status', label: 'Enquiry', value: fStatus, choices: choices(uniq('status', rows.filter((r) => !r.login))), onChange: setFStatus },
  ];
  // A switched-off learner still has an account and counts as left, as on Monitoring.
  const learners = rows.filter(hasLogin);
  const pickedLearners = chosen.filter((r) => r.type === 'Student' && r.login);
  const placeable = pickedLearners.filter((r) => hereOf(r) !== 'left');
  const target = (r: Person) => ({ id: r.id, full_name: r.name, email: r.email || null, class_from_roster: r.klass || null, school_name: r.school || null, has_parent_email: Boolean(r.parentEmail) });
  const progress = (name: string) => (busy.startsWith(`${name}:`) ? `Sending ${busy.slice(name.length + 1)}…` : '');

  return (
    <div className="space-y-5 p-1 pb-10 mobile-page-root">
      <PeopleTabs />
      {listOpen && (
        <ClassListMaker people={listPeople()} session={fSchool !== 'all' ? fSchool : ''} onClose={() => setListOpen(false)}
          start={{ title: fType === 'all' ? 'People' : KIND[fType]?.split(',')[0] ?? fType, columns: ['name', 'kind', 'rc', 'contact', 'school', 'class', 'family'], sort: 'screen', group: 'none' }} />
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground">{admin ? 'Accounts' : 'Records'}</h1>
          <p className="text-sm text-muted-foreground">{filtered.length.toLocaleString('en-GB')} {admin ? `account${filtered.length === 1 ? '' : 's'}` : 'people'}. Tap a name to see everything and act on it.</p>
        </div>
        {admin && <div className="flex flex-wrap gap-2">
          {waiting.length > 0 && <button type="button" disabled={Boolean(busy)} onClick={() => void sendMany(waiting, `Make a login for ${waiting.length} learner${waiting.length === 1 ? '' : 's'} and send each one to the parent?`, 'make')} className={PLAIN_BUTTON}>{progress('make') || `Make logins for all ${waiting.length}`}</button>}
          <button type="button" onClick={() => setAdding(true)} className={MAIN_BUTTON}>Add an account</button>
        </div>}
      </div>

      {learners.length > 0 && <WhoIsHere counts={countHere(learners)} value={fType === 'Student' ? HERE_OF[fFamily] ?? (fFamily === 'all' ? 'all' : null) : null}
        onChange={(value) => { setFType('Student'); setFFamily(FAMILY_OF[value]); }} />}

      <PeopleTools
        search={q} onSearch={setQ} kinds={{}} kind="all" total={rows.length} onKind={() => {}} hint="Name, phone, email or card"
        filters={filters} sort={sort} sorts={SORTS} onSort={setSort} onClear={clearAll}
        onPrint={() => setListOpen(true)} printing={chosen.length ? `Print ${chosen.length} picked` : 'Print a list'}
        count={filtered.length} onRefresh={() => { setTermFacts(null); setPasswords(null); setShowPw(false); void load(); }} busy={loading}
        more={seesPasswords ? (
          <div className="flex flex-wrap items-start gap-2 border-t border-border pt-3">
            <button type="button" aria-pressed={showPw} disabled={Boolean(busy)} onClick={() => void toggleShow()} className={PLAIN_BUTTON}>{busy === 'show' ? 'Opening…' : showPw ? 'Hide passwords' : 'Show passwords'}</button>
            <details className="open:w-full">
              <summary className={`${PLAIN_BUTTON} cursor-pointer list-none`}>Print logins</summary>
              <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" disabled={Boolean(busy) || !working.some(hasLogin)} onClick={() => void printCards(working)} className={PLAIN_BUTTON}>Print login cards</button>
            <button type="button" disabled={Boolean(busy) || !working.some(hasLogin)} onClick={() => void passwordList(false)} className={PLAIN_BUTTON}>Print passwords</button>
            <button type="button" disabled={Boolean(busy) || !working.some(hasLogin)} onClick={() => void passwordList(true)} className={PLAIN_BUTTON}>Save passwords as PDF</button>
              </div>
            </details>
          </div>
        ) : undefined}
      />

      {chosen.length > 0 && (
        <div role="status" className="flex flex-wrap items-center gap-2 rounded-xl border border-primary/30 bg-primary/5 px-3 py-2 text-sm font-semibold text-foreground">
          <span className="mr-auto">{chosen.length} picked</span>
          <button type="button" onClick={() => setPicked(new Set())} className={PLAIN_BUTTON}>Clear</button>
          {seesTerm && pickedLearners.length > 0 && <button type="button" onClick={() => setWriting(true)} className={PLAIN_BUTTON}>Message their parents</button>}
          {seesTerm && placeable.length > 0 && <button type="button" onClick={() => setPlacing(true)} className={PLAIN_BUTTON}>Put in a class</button>}
          {admin && chosen.some((r) => r.studentRowId) && <button type="button" disabled={Boolean(busy)} className={MAIN_BUTTON}
            onClick={() => { const n = chosen.filter((r) => r.studentRowId).length; void sendMany(chosen, `Give ${n} learner${n === 1 ? '' : 's'} a new password and send it to the parent?\n\nTheir old passwords stop working.`, 'send'); }}>{progress('send') || 'New passwords and send'}</button>}
        </div>
      )}
      {needsTerm && (termErr
        ? <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-foreground"><span>{termErr}</span><button type="button" onClick={() => void readTerm()} className={PLAIN_BUTTON}>Try again</button></div>
        : <p role="status" className="text-sm font-semibold text-foreground">Reading this term’s results and classes…</p>)}
      {err && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-foreground">
          <span>{err}</span><button type="button" onClick={() => void load()} className={PLAIN_BUTTON}>Try again</button>
        </div>
      )}

      <PeopleList
        rows={visibleRecords} total={filtered.length} picked={(row) => picked.has(keyOf(row))} onPick={pick} allPicked={allPicked} onPickAll={pickAll}
        onOpen={(row) => { setShownFor(''); setOpenKey(keyOf(row)); }} onCopy={(row) => void copy(row.rcCode ?? '', `Copied ${row.rcCode}`, `${row.id}:rc`)} copied={copied}
        accountsOnly={admin} password={showPw ? (row) => passwords?.get(row.id) : undefined}
        empty={needsTerm && !termErr ? 'One moment…' : loading ? 'Loading people…' : err ? 'The list could not be loaded.' : 'Nobody matches. Try fewer letters, or clear the filters.'}
      />
      {pageCount > 1 && (
        <div className="flex items-center justify-center gap-3">
          <button type="button" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)} className={PLAIN_BUTTON}>Previous</button>
          <span role="status" className="text-sm">Page {currentPage} of {pageCount}</span>
          <button type="button" disabled={currentPage === pageCount} onClick={() => setPage(currentPage + 1)} className={PLAIN_BUTTON}>Next</button>
        </div>
      )}

      {admin && <PutRight onRemove={remove} onChanged={() => { setPasswords(null); setShowPw(false); void load(); }} />}

      {open && (
        <PersonPanel
          person={open} admin={admin} self={open.id === profile?.id} seesPasswords={seesPasswords} registeredOn={fmtDate(open.registered)}
          password={(showPw || shownFor === openKey) && passwords ? passwords.get(open.id) ?? null : undefined}
          onClose={() => { if (!send && !editing && !choosing) setOpenKey(''); }}
          does={{
            send: setSend, edit: () => setEditing(true), choosePassword: () => setChoosing(true), remove: () => void remove(open),
            showPassword: () => void readPasswords().then((map) => { if (map) setShownFor(openKey); }),
            printCard: () => void printCards([open]),
            copyLogin: () => void copy(loginText({ name: open.name, email: open.email, password: showPw || shownFor === openKey ? passwords?.get(open.id) : null, code: open.rcCode, parentEmail: open.type === 'Student' ? open.parentEmail : null }, window.location.origin), 'Login copied'),
            copy: (text, said) => void copy(text, said),
            copyDetails: () => void copy([`${open.name} (${open.type})`, open.rcCode && `Card code: ${open.rcCode}`, open.school && `School: ${open.school}`, open.klass && `Class: ${open.klass}`, open.email && `Email: ${open.email}`, open.phone && `Phone: ${open.phone}`, open.parentName && `Parent: ${open.parentName}`].filter(Boolean).join('\n'), 'Details copied'),
          }}
        />
      )}
      {open && send && open.studentRowId && (
        <SendLogin action={send} to={{ studentRowId: open.studentRowId, name: open.name, school: open.school, email: open.email, parentEmail: open.parentEmail, phone: open.phone }}
          onClose={() => { setSend(null); if (!changed.current) return; changed.current = false; if (open.login === 'none') setOpenKey(''); void load(); }}
          onSent={(login) => { changed.current = send === 'activate' || send === 'resend'; if (login?.password && open.login !== 'none') keepPassword(open.id, login.password); }} />
      )}
      {open && editing && <EditAccount person={open} onClose={() => setEditing(false)} onSaved={(change) => setRows((now) => now.map((r) => (keyOf(r) === openKey ? { ...r, ...change, status: change.login === 'on' ? 'Active' : 'Inactive', ...(r.type === 'Student' ? {} : { phone: change.accountPhone }) } : r)))} />}
      {open && choosing && <ChoosePassword person={open} onClose={() => setChoosing(false)} onSaved={(password) => keepPassword(open.id, password)} />}
      <ParentReachOutModal isOpen={writing} onClose={() => setWriting(false)} initialPerson={pickedLearners.length === 1 ? target(pickedLearners[0]) : null} recipients={pickedLearners.map(target)} />
      <QuickClassPlacementModal isOpen={placing} onClose={() => setPlacing(false)} students={placeable.map(target)} onPlaced={() => { setPlacing(false); setPicked(new Set()); setTermFacts(null); void load(); }} />
      {adding && <AddAccount onClose={() => setAdding(false)} onAdded={() => void load()} />}
    </div>
  );
}
