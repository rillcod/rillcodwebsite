// @refresh reset
'use client';

import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/contexts/auth-context';
import {
  ShieldCheckIcon, MagnifyingGlassIcon, ArrowPathIcon,
  ChevronLeftIcon, ChevronRightIcon, UserGroupIcon,
} from '@/lib/icons';
import { toast } from 'sonner';
import { isStaffRole } from '@/lib/dashboard/route-access';
import { fetchActionJson } from '@/lib/async-timeout';
import { useSearchParams } from 'next/navigation';
import { JoinedFamilies, type LinkRow } from '@/components/parents/JoinedFamilies';
import { LearnersWithoutParent, type UnlinkedRow } from '@/components/parents/LearnersWithoutParent';
import { MAIN_BUTTON } from '@/components/people/PeopleList';
import { ParentSetupBoard } from '@/components/parents/ParentSetupBoard';

function customerError(response: Response, error: unknown, fallback: string): string {
  return response.status < 500 && typeof error === 'string' && error.trim() ? error : fallback;
}

type AuditRow = {
  id: string;
  student_id: string | null;
  parent_id: string | null;
  email: string | null;
  phone: string | null;
  action: string;
  action_label?: string;
  next_action?: string | null;
  siblings_linked: number;
  note: string | null;
  created_at: string;
  student_name?: string | null;
  parent_name?: string | null;
};

const ACTION_STYLE: Record<string, string> = {
  linked: 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 border-emerald-500/30',
  blocked: 'bg-rose-500/20 text-rose-600 dark:text-rose-400 border-rose-500/30',
  code_sent: 'bg-amber-500/20 text-amber-600 dark:text-amber-400 border-amber-500/30',
  code_delivery_failed: 'bg-rose-500/20 text-rose-600 dark:text-rose-400 border-rose-500/30',
  otp_verified: 'bg-sky-500/20 text-sky-600 dark:text-sky-400 border-sky-500/30',
  otp_failed: 'bg-orange-500/20 text-orange-600 dark:text-orange-400 border-orange-500/30',
  completion_failed: 'bg-rose-500/20 text-rose-600 dark:text-rose-400 border-rose-500/30',
  unlinked: 'bg-orange-500/20 text-orange-600 dark:text-orange-400 border-orange-500/30',
};

type Person = { id: string; full_name: string; email?: string | null; school_name?: string | null; class_name?: string | null };

// Debounced search picker used to choose a parent or a student for a manual link.
function PersonPicker({ kind, value, onChange, placeholder }: {
  kind: 'parent' | 'student'; value: Person | null; onChange: (p: Person | null) => void; placeholder: string;
}) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Person[]>([]);
  const [open, setOpen] = useState(false);
  const [searchError, setSearchError] = useState(false);
  useEffect(() => {
    if (value) return;
    const t = q.trim();
    if (t.length < 2) { setResults([]); return; }
    let cancelled = false;
    const id = setTimeout(() => {
      setSearchError(false);
      void fetchActionJson<{ rows: Person[] }>(`/api/parent-claim/links?find=${kind}&q=${encodeURIComponent(t)}`)
        .then(({ response, data }) => {
          if (cancelled) return;
          if (!response.ok) throw new Error('Search unavailable');
          setResults(data.rows ?? []);
        })
        .catch(() => {
          if (!cancelled) { setResults([]); setSearchError(true); }
        });
    }, 250);
    return () => { cancelled = true; clearTimeout(id); };
  }, [q, kind, value]);

  if (value) {
    return (
      <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-primary/30 bg-primary/5">
        <div className="min-w-0">
          <p className="text-sm font-bold truncate">{value.full_name}</p>
          <p className="text-xs text-muted-foreground truncate">{value.email || [value.class_name, value.school_name].filter(Boolean).join(' · ') || '—'}</p>
        </div>
        <button type="button" onClick={() => onChange(null)} className="min-h-11 flex-shrink-0 px-2 text-sm font-semibold text-primary hover:underline">Change</button>
      </div>
    );
  }
  return (
    <div className="relative">
      <input
        value={q}
        onChange={e => { setQ(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        placeholder={placeholder}
        aria-label={kind === 'parent' ? 'Find a parent' : 'Find a child'}
        className="min-h-11 w-full rounded-xl border border-border bg-background px-3 text-base text-foreground"
      />
      {searchError && <p className="mt-1 text-xs font-medium text-rose-600 dark:text-rose-400">Search is temporarily unavailable. Try again.</p>}
      {open && results.length > 0 && (
        <div className="absolute z-20 mt-1 w-full max-h-64 overflow-auto rounded-xl border border-border bg-card shadow-xl">
          {results.map(r => (
            <button key={r.id} type="button" onMouseDown={() => { onChange(r); setOpen(false); setQ(''); }}
              className="w-full text-left px-3 py-2 hover:bg-muted/40 border-b border-border/40 last:border-0">
              <p className="text-sm font-bold">{r.full_name}</p>
              <p className="text-xs text-muted-foreground truncate">{r.email || [r.class_name, r.school_name].filter(Boolean).join(' · ') || '—'}</p>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default function ParentClaimsAuditPage() {
  const { profile, loading: authLoading } = useAuth();
  const searchParams = useSearchParams();
  const requestedTab = searchParams.get('tab');
  const [tab, setTab] = useState<'board' | 'audit' | 'unlinked' | 'links'>(
    requestedTab === 'unlinked' || requestedTab === 'links' || requestedTab === 'audit' ? requestedTab : 'board',
  );
  const [turn, setTurn] = useState(0);
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [unlinked, setUnlinked] = useState<UnlinkedRow[]>([]);
  const [links, setLinks] = useState<LinkRow[]>([]);
  const [linksLoading, setLinksLoading] = useState(false);
  const [linkBusy, setLinkBusy] = useState(false);
  const [pickParent, setPickParent] = useState<Person | null>(null);
  const [pickStudent, setPickStudent] = useState<Person | null>(null);
  const [inviting, setInviting] = useState(false);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [action, setAction] = useState(searchParams.get('action') ?? '');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [auditError, setAuditError] = useState('');
  const LIMIT = 50;

  const load = useCallback(async () => {
    setLoading(true);
    setAuditError('');
    try {
      const params = new URLSearchParams({ page: String(page), limit: String(LIMIT) });
      if (search.trim()) params.set('search', search.trim());
      if (action) params.set('action', action);
      const { response, data } = await fetchActionJson<{ rows: AuditRow[]; total: number; error: string }>(`/api/parent-claim/audit?${params}`);
      if (!response.ok) throw new Error(customerError(response, data.error, 'Could not load parent claim activity.'));
      setRows(data.rows ?? []);
      setTotal(data.total ?? 0);
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Could not load parent claim activity.';
      setAuditError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }, [page, search, action]);

  const loadUnlinked = useCallback(async () => {
    setLoading(true);
    try {
      const { response, data } = await fetchActionJson<{ rows: UnlinkedRow[]; error: string }>('/api/parent-claim/unlinked');
      if (!response.ok) throw new Error(customerError(response, data.error, 'Could not load unlinked students.'));
      setUnlinked(data.rows ?? []);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not load unlinked students');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadLinks = useCallback(async () => {
    setLinksLoading(true);
    try {
      const { response, data } = await fetchActionJson<{ rows: LinkRow[]; error: string }>('/api/parent-claim/links');
      if (!response.ok) throw new Error(customerError(response, data.error, 'Could not load parent links.'));
      setLinks(data.rows ?? []);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not load links');
    } finally {
      setLinksLoading(false);
    }
  }, []);

  async function createLink() {
    if (!pickParent || !pickStudent) return;
    setLinkBusy(true);
    try {
      const { response, data } = await fetchActionJson<{ error: string }>('/api/parent-claim/links', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ parentId: pickParent.id, studentUserId: pickStudent.id }),
      });
      if (!response.ok) throw new Error(customerError(response, data.error, 'Could not create the parent link.'));
      toast.success(`${pickParent.full_name} is now the parent of ${pickStudent.full_name}`);
      setPickParent(null); setPickStudent(null);
      void loadLinks();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not create link');
    } finally {
      setLinkBusy(false);
    }
  }

  async function unlinkLink({ id, parent_name, student_name }: LinkRow) {
    if (!confirm(`Take ${student_name || 'this child'} away from ${parent_name || 'this parent'}?\n\nThe parent will no longer see the child’s results. You can join them again.`)) return;
    try {
      const { response, data } = await fetchActionJson<{ error: string }>('/api/parent-claim/links', {
        method: 'DELETE', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ linkId: id }),
      });
      if (!response.ok) throw new Error(customerError(response, data.error, 'Could not remove the parent link.'));
      toast.success(`${student_name || 'The child'} has no parent joined now`);
      void loadLinks();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not remove link');
    }
  }

  useEffect(() => {
    if (!authLoading && profile && isStaffRole(profile.role)) {
      if (tab === 'audit') void load();
      else if (tab === 'unlinked') void loadUnlinked();
      else if (tab === 'links') void loadLinks();
    }
  }, [authLoading, profile, tab, load, loadUnlinked, loadLinks]);

  async function sendInvites(ids: string[]) {
    if (ids.length === 0) return;
    setInviting(true);
    try {
      const { response, data } = await fetchActionJson<{ sent: number; failed: number; error: string }>('/api/parent-claim/unlinked', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ studentUserIds: ids }),
      });
      if (!response.ok) throw new Error(customerError(response, data.error, 'Could not send parent invitations.'));
      toast.success(`Sent ${data.sent ?? 0} invite(s)${data.failed ? ` · ${data.failed} failed` : ''}`);
      void loadUnlinked();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not send invites');
    } finally {
      setInviting(false);
    }
  }

  if (authLoading) {
    return <div className="p-8 text-center text-muted-foreground text-sm">Loading…</div>;
  }
  if (!profile || !isStaffRole(profile.role)) {
    return <div className="p-8 text-center text-rose-600 dark:text-rose-400 text-sm font-bold">Staff access only.</div>;
  }

  const totalPages = Math.max(1, Math.ceil(total / LIMIT));

  return (
    <div className="max-w-6xl mx-auto px-4 py-8 space-y-6 mobile-page-root">
      <header className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="h-12 w-12 shrink-0 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center">
            <UserGroupIcon className="w-6 h-6 text-primary" />
          </div>
          <div>
            <h1 className="text-2xl font-black tracking-tight">Parents and their children</h1>
            <p className="text-sm text-muted-foreground mt-1">
              See who has opened their page, who was never told, and who needs a call.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => { if (tab === 'audit') void load(); else if (tab === 'unlinked') void loadUnlinked(); else if (tab === 'links') void loadLinks(); else setTurn((n) => n + 1); }}
          className="inline-flex min-h-11 items-center justify-center gap-2 self-start rounded-xl border border-border px-4 text-sm font-semibold hover:bg-muted"
        >
          <ArrowPathIcon className={`w-4 h-4 ${loading || linksLoading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </header>

      <div role="group" aria-label="Show" className="grid grid-cols-2 gap-1 rounded-xl border border-border bg-card p-1 sm:grid-cols-4">
        {(['board', 'links', 'unlinked', 'audit'] as const).map(t => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            aria-pressed={tab === t}
            className={`min-h-11 rounded-lg px-2 text-sm font-semibold ${tab === t ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}
          >
            {t === 'board' ? 'Progress' : t === 'audit' ? 'Everything that happened' : t === 'unlinked' ? 'Learners with no parent' : 'Joined families'}
          </button>
        ))}
      </div>

      {tab === 'board' ? <ParentSetupBoard key={turn} onLinkByHand={() => setTab('links')} /> : tab === 'links' ? (
        <div className="space-y-5">
          {/* Create a link */}
          <div className="space-y-3 rounded-2xl border border-border bg-card p-4 sm:p-5">
            <h2 className="text-lg font-bold text-foreground">Join a child to a parent</h2>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-[1fr_1fr_auto] md:items-end">
              <div className="space-y-1">
                <p className="text-sm font-medium text-foreground">Child</p>
                <PersonPicker kind="student" value={pickStudent} onChange={setPickStudent} placeholder="Type the child’s name" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-medium text-foreground">Parent</p>
                <PersonPicker kind="parent" value={pickParent} onChange={setPickParent} placeholder="Type the parent’s name or email" />
              </div>
              <button type="button" disabled={!pickParent || !pickStudent || linkBusy} onClick={() => void createLink()} className={MAIN_BUTTON}>{linkBusy ? 'Joining…' : 'Join them'}</button>
            </div>
            <p className="text-sm text-muted-foreground">The parent can then see this child’s results. Nothing is sent to them.</p>
          </div>
          {linksLoading && !links.length ? <p className="rounded-2xl border border-border bg-card p-10 text-center text-muted-foreground">Loading the families…</p>
            : <JoinedFamilies links={links} onUnlink={(l) => void unlinkLink(l)} onChanged={() => { toast.success('The parent’s name is saved'); void loadLinks(); }} />}
        </div>
      ) : tab === 'unlinked' ? (
        <LearnersWithoutParent rows={unlinked} loading={loading} inviting={inviting} onInvite={sendInvites} onJoin={(row) => {
          setPickStudent({ id: row.studentUserId, full_name: row.fullName, school_name: row.schoolName, class_name: row.className });
          setPickParent(null);
          setTab('links');
        }} />
      ) : (
        <>
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <MagnifyingGlassIcon className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input aria-label="Search parent claims"
            className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-border bg-card text-sm"
            placeholder="Search email, phone, note…"
            value={search}
            onChange={e => { setSearch(e.target.value); setPage(1); }}
          />
        </div>
        <select
          className="px-4 py-2.5 rounded-xl border border-border bg-card text-sm font-bold"
          value={action}
          onChange={e => { setAction(e.target.value); setPage(1); }}
        >
          <option value="">All actions</option>
          <option value="linked">Linked</option>
          <option value="code_sent">Code sent</option>
          <option value="code_delivery_failed">Code delivery failed</option>
          <option value="blocked">Blocked</option>
          <option value="completion_failed">Setup failed</option>
          <option value="unlinked">Unlinked</option>
        </select>
      </div>

      <div className="rounded-2xl border border-border bg-card overflow-hidden">
        {loading ? (
          <div className="p-12 text-center text-muted-foreground text-sm">Loading audit entries…</div>
        ) : auditError ? (
          <div className="p-8 text-center space-y-3" role="alert">
            <p className="text-sm font-semibold text-rose-600 dark:text-rose-400">{auditError}</p>
            <button type="button" onClick={() => void load()} className="px-4 py-2 rounded-xl border border-border text-xs font-black uppercase tracking-widest hover:bg-muted">
              Try again
            </button>
          </div>
        ) : rows.length === 0 ? (
          <div className="p-12 text-center text-muted-foreground text-sm">No parent claim activity yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-muted/40 text-[10px] font-black uppercase tracking-widest text-muted-foreground">
                  <th className="text-left px-4 py-3">When</th>
                  <th className="text-left px-4 py-3">Action</th>
                  <th className="text-left px-4 py-3">Parent contact</th>
                  <th className="text-left px-4 py-3">Child</th>
                  <th className="text-left px-4 py-3">Details</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(row => (
                  <tr key={row.id} className="border-b border-border/60 hover:bg-muted/20">
                    <td className="px-4 py-3 whitespace-nowrap text-xs text-muted-foreground">
                      {new Date(row.created_at).toLocaleString()}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-black uppercase border ${ACTION_STYLE[row.action] ?? 'bg-muted text-muted-foreground border-border'}`}>
                        {row.action_label || 'Parent claim activity'}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-bold text-foreground">{row.parent_name || row.email || '—'}</p>
                      <p className="text-xs text-muted-foreground">{row.email}{row.phone ? ` · ${row.phone}` : ''}</p>
                    </td>
                    <td className="px-4 py-3 font-medium">{row.student_name || '—'}</td>
                    <td className="px-4 py-3 text-xs text-muted-foreground">
                      {row.siblings_linked > 0 && <span>{row.siblings_linked} sibling(s) linked · </span>}
                      {row.note || '—'}
                      {row.next_action && <p className="mt-1 font-semibold text-foreground">Next: {row.next_action}</p>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {totalPages > 1 && (
        <div className="flex items-center justify-between text-xs font-bold text-muted-foreground">
          <span>Page {page} of {totalPages} · {total} entries</span>
          <div className="flex gap-2">
            <button type="button" disabled={page <= 1} onClick={() => setPage(p => p - 1)} className="p-2 rounded-lg border border-border disabled:opacity-40">
              <ChevronLeftIcon className="w-4 h-4" />
            </button>
            <button type="button" disabled={page >= totalPages} onClick={() => setPage(p => p + 1)} className="p-2 rounded-lg border border-border disabled:opacity-40">
              <ChevronRightIcon className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      <div className="rounded-xl border border-primary/20 bg-primary/5 p-4 flex gap-3">
        <ShieldCheckIcon className="w-5 h-5 text-primary flex-shrink-0" />
        <p className="text-xs text-muted-foreground leading-relaxed">
          <strong className="text-foreground">Blocked</strong> means somebody tried to join a child who already has a parent.
          To write to parents who are not joined yet, use <strong className="text-foreground">Learners with no parent</strong>.
        </p>
      </div>
        </>
      )}
    </div>
  );
}
