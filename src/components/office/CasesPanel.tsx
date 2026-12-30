'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useOfficeOptional, useOfficeReload } from './OfficeContext';

type CaseEvent = { id: string; channel: string; direction: string; subject?: string | null; body: string; created_at: string };
type Delivery = { id: string; channel: string; status: string; created_at: string };
type Staff = { id: string; full_name: string; role: string };
type CaseRow = {
  id: string;
  subject: string;
  status: string;
  priority: string;
  requester_name?: string | null;
  channels: string[];
  next_action?: string | null;
  next_action_due_at?: string | null;
  restricted?: boolean;
  assigned_to?: string | null;
  assigned_name?: string | null;
  satisfaction_score?: number | null;
  updated_at: string;
  events?: CaseEvent[];
  delivery?: Delivery[];
  incident?: { incident_type: string; risk_level: string; status: string } | null;
};

const channelName = (value: string) =>
  ({ in_app: 'In the app', email: 'Email', whatsapp: 'WhatsApp', feedback: 'Feedback form', system: 'Office record' }[value] || value);
const directionName = (value: string) =>
  ({ inbound: 'Received', outbound: 'Sent', internal: 'Staff note' }[value] || value);
const stageName = (value: string) =>
  ({
    active: 'To do',
    nobody: 'Nobody on it',
    finished: 'Finished',
    all: 'All',
    open: 'Open',
    reopened: 'Needs help again',
    in_progress: 'Being handled',
    pending_customer: 'Waiting for the family',
    resolved: 'Solved',
    closed: 'Closed',
    queued: 'Waiting to send',
    sent: 'Sent',
    delivered: 'Delivered',
    read: 'Read',
    failed: 'Failed',
    suppressed: 'Stopped by preference',
  }[value] || value.replace('_', ' '));

/** The time as this person's clock shows it; the saved time is in world time. */
function localDateTime(value?: string | null) {
  if (!value) return '';
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

const FINISHED = ['resolved', 'closed'];
const inStage = (row: CaseRow, stage: string) =>
  stage === 'all' || (stage === 'active' ? !FINISHED.includes(row.status) : stage === 'finished' ? FINISHED.includes(row.status) : stage === 'nobody' ? !FINISHED.includes(row.status) && !row.assigned_to : row.status === stage);
const isLate = (row: CaseRow) =>
  !FINISHED.includes(row.status) && !!row.next_action_due_at && new Date(row.next_action_due_at).getTime() < Date.now();
const statusBadgeClass = (status: string) => {
  if (status === 'resolved' || status === 'closed') return 'bg-emerald-500/15 text-emerald-900 dark:text-emerald-200';
  if (status === 'pending_customer') return 'bg-sky-500/15 text-sky-900 dark:text-sky-200';
  if (status === 'reopened') return 'bg-rose-500/15 text-rose-900 dark:text-rose-200';
  if (status === 'in_progress') return 'bg-primary/15 text-primary';
  return 'bg-amber-500/15 text-amber-900 dark:text-amber-200';
};

type Props = { embedded?: boolean; initialCaseId?: string | null };

export function CasesPanel({ embedded = false, initialCaseId = null }: Props) {
  const office = useOfficeOptional();
  const [rows, setRows] = useState<CaseRow[]>([]);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [role, setRole] = useState('');
  const [selected, setSelected] = useState<CaseRow | null>(null);
  const [canManage, setCanManage] = useState(false);
  const [filter, setFilter] = useState('active');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [nextAction, setNextAction] = useState('');
  const [nextActionDue, setNextActionDue] = useState('');
  const [score, setScore] = useState(0);
  const [outcome, setOutcome] = useState('');
  const [error, setError] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkAssignTo, setBulkAssignTo] = useState('');
  const [bulkWorking, setBulkWorking] = useState(false);
  const [saving, setSaving] = useState(false);
  const detail = useRef<HTMLDivElement>(null);
  const wanted = useRef<string | null>(null);

  async function load() {
    try {
      const response = await fetch('/api/communication-cases', { cache: 'no-store' });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(json.error || 'Unable to load requests.');
      setRows(json.data || []);
      setRole(json.role || '');
      setStaff(json.staff || []);
      setError('');
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Unable to load requests.');
    } finally {
      setLoading(false);
    }
  }

  function closeCase() {
    wanted.current = null;
    setSelected(null);
    setError('');
    office?.clearCase();
  }

  async function openCase(id: string, syncUrl = true) {
    wanted.current = id;
    try {
      const response = await fetch(`/api/communication-cases?id=${id}`, { cache: 'no-store' });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(json.error || 'Unable to open this request.');
      // Another request was opened, or this one closed, while it was loading.
      if (wanted.current !== id) return;
      setSelected(json.data);
      setCanManage(Boolean(json.canManage));
      if (json.staff) setStaff(json.staff.filter((person: Staff) => !json.data.restricted || person.role === 'admin'));
      setNextAction(json.data.next_action || '');
      setNextActionDue(localDateTime(json.data.next_action_due_at));
      setError('');
      if (syncUrl && office && office.caseId !== id) office.openCase(id);
    } catch (openError) {
      setError(openError instanceof Error ? openError.message : 'Unable to open this request.');
    }
  }

  useOfficeReload(['cases', 'duty', 'feedback', 'desk', 'inbox'], load);

  useEffect(() => {
    const id =
      initialCaseId ||
      (typeof window !== 'undefined' && !office ? new URLSearchParams(window.location.search).get('id') : null);
    if (id) void openCase(id, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- open when case id from shell changes
  }, [initialCaseId]);

  const selectedId = selected?.id;
  useEffect(() => {
    // On a phone the request takes the place of the list, so begin at its top.
    if (selectedId && window.innerWidth < 1024) detail.current?.scrollIntoView({ block: 'start' });
  }, [selectedId]);

  async function save(payload: Record<string, unknown>) {
    if (!selected) return;
    setError('');
    setSaving(true);
    try {
      const response = await fetch('/api/communication-cases', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: selected.id, ...payload }),
      });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(json.error || 'Unable to save.');
      await load();
      if (wanted.current === selected.id) await openCase(selected.id, false);
      if (json.warning) setError(json.warning);
      office?.notifyOfficeChange('cases');
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Unable to save.');
    } finally {
      setSaving(false);
    }
  }

  async function bulkAssign() {
    if (!selectedIds.length || !bulkAssignTo) return;
    setBulkWorking(true);
    setError('');
    try {
      const response = await fetch('/api/communication-cases', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: selectedIds, assignedTo: bulkAssignTo }),
      });
      const json = await response.json();
      if (!response.ok) throw new Error(json.error || 'Unable to bulk-assign.');
      setSelectedIds([]);
      setBulkAssignTo('');
      await load();
      if (json.warning) setError(json.warning);
      office?.notifyOfficeChange('cases');
    } catch (bulkError) {
      setError(bulkError instanceof Error ? bulkError.message : 'Unable to bulk-assign.');
    } finally {
      setBulkWorking(false);
    }
  }

  function toggleSelected(id: string) {
    setSelectedIds((current) => (current.includes(id) ? current.filter((rowId) => rowId !== id) : [...current, id]));
  }

  const visible = useMemo(
    () =>
      rows
        .filter((row) => inStage(row, filter))
        .filter((row) => {
          const words = search.toLowerCase().split(/\s+/).filter(Boolean);
          const text = `${row.requester_name ?? ''} ${row.subject} ${row.assigned_name ?? ''} ${row.next_action ?? ''}`.toLowerCase();
          return words.every((word) => text.includes(word));
        })
        // Unfinished work: what is due first comes first, then what has waited longest.
        .sort((a, b) => FINISHED.includes(a.status) || FINISHED.includes(b.status)
          ? 0
          : (a.next_action_due_at ?? '9999').localeCompare(b.next_action_due_at ?? '9999') || a.updated_at.localeCompare(b.updated_at)),
    [rows, filter, search],
  );

  return (
    <div className={embedded ? 'space-y-4' : 'mx-auto max-w-7xl space-y-6 p-4 md:p-8'}>
      {!embedded && <h1 className="text-xl font-bold text-foreground">Help requests</h1>}
      {error ? (
        <p role="alert" className="rounded-xl bg-red-500/10 p-3 text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      ) : null}
      {role === 'admin' && selectedIds.length ? (
        <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-primary/30 bg-primary/5 p-4">
          <p className="w-full text-sm font-bold">{selectedIds.length} selected</p>
          <label className="min-w-[220px] flex-1 space-y-1">
            <span className="text-xs font-bold text-muted-foreground">Who will do them?</span>
            <select
              value={bulkAssignTo}
              onChange={(event) => setBulkAssignTo(event.target.value)}
              className="min-h-11 w-full rounded-xl border border-border bg-background p-3 text-sm"
            >
              <option value="">Choose a person</option>
              {staff.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.full_name} — {person.role === 'teacher' ? 'Teacher' : 'Administrator'}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            disabled={!bulkAssignTo || bulkWorking}
            onClick={() => void bulkAssign()}
            className="min-h-11 rounded-xl bg-primary px-4 py-2 text-sm font-bold text-primary-foreground disabled:opacity-50"
          >
            {bulkWorking ? 'Saving…' : 'Give to them'}
          </button>
          <button
            type="button"
            onClick={() => setSelectedIds([])}
            className="min-h-11 rounded-xl border border-border px-4 py-2 text-sm font-bold"
          >
            Clear
          </button>
        </div>
      ) : null}
      <div className={`-mx-1 gap-2 overflow-x-auto px-1 pb-1 scrollbar-hide ${selected ? 'hidden lg:flex' : 'flex'}`}>
        {['active', 'nobody', 'pending_customer', 'finished', 'all'].filter((value) => value !== 'nobody' || role === 'admin').map((value) => (
          <button
            key={value}
            type="button"
            onClick={() => setFilter(value)}
            className={`min-h-11 shrink-0 touch-manipulation rounded-full px-3 py-2 text-xs font-bold ${
              filter === value ? 'bg-primary text-primary-foreground' : 'bg-muted'
            }`}
          >
            {stageName(value)} <span className="tabular-nums">{rows.filter((row) => inStage(row, value)).length}</span>
          </button>
        ))}
      </div>
      <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} aria-label="Search requests" placeholder="Search a name or request"
        className={`min-h-11 w-full rounded-xl border border-border bg-background px-4 text-base sm:text-sm ${selected ? 'hidden lg:block' : ''}`} />
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
        <div className={`min-w-0 space-y-2.5 ${selected ? 'hidden lg:block' : ''}`}>
          {visible.map((row) => {
            const isSelected = selected?.id === row.id;
            const late = isLate(row);
            const unassigned = !FINISHED.includes(row.status) && !row.assigned_to;
            return (
            <div key={row.id} className="flex gap-2">
              {role === 'admin' ? (
                <input
                  type="checkbox"
                  checked={selectedIds.includes(row.id)}
                  onChange={() => toggleSelected(row.id)}
                  className="mt-5 h-5 w-5 shrink-0 accent-primary"
                  aria-label={`Select ${row.subject}`}
                />
              ) : null}
              <button
                type="button"
                onClick={() => void openCase(row.id)}
                className={`block min-h-11 min-w-0 flex-1 touch-manipulation rounded-2xl border p-4 text-left transition-colors ${
                  isSelected
                    ? 'border-primary bg-primary/5 ring-1 ring-primary/30'
                    : late
                      ? 'border-rose-500/40 bg-card hover:bg-muted/30'
                      : 'border-border bg-card hover:bg-muted/30'
                }`}
              >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-semibold text-muted-foreground">
                      {(row.channels || []).map(channelName).join(' + ') || 'Office message'}
                    </span>
                    {unassigned && (
                      <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-bold text-amber-900 dark:text-amber-200">
                        Unassigned
                      </span>
                    )}
                    {['high', 'urgent'].includes(row.priority) && (
                      <span className="rounded-full bg-rose-500/15 px-2 py-0.5 text-[11px] font-bold text-rose-900 dark:text-rose-200">
                        Urgent
                      </span>
                    )}
                  </div>
                  <h2 className="mt-1 break-words text-sm font-bold text-foreground sm:text-base">
                    {row.subject}
                  </h2>
                  <p className="mt-1 text-xs text-muted-foreground">
                    <span className="font-semibold text-foreground">{row.requester_name || 'Somebody'}</span>
                    {' · '}
                    {row.assigned_name ? `With ${row.assigned_name}` : 'Nobody on it'}
                    {' · '}
                    {new Date(row.updated_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                  </p>
                  {late ? (
                    <p className="mt-1.5 text-xs font-bold text-rose-700 dark:text-rose-300">
                      Overdue · due {new Date(row.next_action_due_at!).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}
                    </p>
                  ) : null}
                  <p className="mt-2 text-xs font-semibold text-primary">Next: {row.next_action || 'Read and reply'}</p>
                </div>
                <span className={`h-fit shrink-0 rounded-full px-2.5 py-1 text-xs font-bold ${statusBadgeClass(row.status)}`}>
                  {stageName(row.status)}
                </span>
              </div>
              </button>
            </div>
            );
          })}
          {visible.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border p-8 text-center">
              <p className="text-sm font-semibold text-foreground">
                {loading ? 'Loading requests…' : search ? 'No request matches that search.' : 'No requests in this view.'}
              </p>
              {(search || filter !== 'all') && !loading && (
                <button
                  type="button"
                  onClick={() => { setSearch(''); setFilter('all'); }}
                  className="mt-3 min-h-10 rounded-xl border border-border px-4 text-xs font-bold text-foreground hover:bg-muted"
                >
                  Show all requests
                </button>
              )}
            </div>
          ) : null}
        </div>
        <div ref={detail} className={`min-w-0 scroll-mt-20 rounded-2xl border border-border bg-card p-4 sm:p-5 ${selected ? '' : 'hidden lg:block'}`}>
          {selected ? (
            <div className="space-y-5">
              <button type="button" onClick={closeCase} className="min-h-11 touch-manipulation rounded-xl border border-border px-4 text-sm font-semibold lg:hidden">Back to the list</button>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-bold text-primary">{selected.requester_name || 'Somebody'}</p>
                  <h2 className="mt-1 break-words text-xl font-bold sm:text-2xl">{selected.subject}</h2>
                  <p className="mt-2 text-xs font-bold text-muted-foreground">
                    {selected.assigned_name ? `With ${selected.assigned_name}` : 'Nobody is on it'}
                    {selected.restricted ? '. Private, for the office only' : ''}
                  </p>
                </div>
                {['high', 'urgent'].includes(selected.priority) && <span className="rounded-full bg-rose-500/15 px-3 py-1 text-xs font-bold text-rose-900 dark:text-rose-200">Urgent</span>}
              </div>
              {canManage ? (
                <>
                  {role === 'admin' ? (
                    <div>
                      <label className="text-xs font-bold text-muted-foreground">Who will do it?</label>
                      <select
                        value={selected.assigned_to || ''}
                        disabled={saving}
                        onChange={(event) => void save({ assignedTo: event.target.value })}
                        className="mt-2 min-h-11 w-full rounded-xl border border-border bg-background p-3 text-sm"
                      >
                        <option value="">Not assigned yet</option>
                        {staff.map((person) => (
                          <option key={person.id} value={person.id}>
                            {person.full_name} — {person.role === 'teacher' ? 'Teacher' : 'Administrator'}
                          </option>
                        ))}
                      </select>
                      {!selected.assigned_to && office?.duty?.primaryId ? (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void save({ assignedTo: office.duty!.primaryId })}
                          className="mt-3 min-h-11 touch-manipulation rounded-xl bg-primary px-4 py-2 text-sm font-bold text-primary-foreground"
                        >
                          Give to {office.duty.primaryName || 'the person on duty'}
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                  <div>
                    <p className="text-xs font-bold text-muted-foreground">How is it going?</p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {['reopened', 'in_progress', 'pending_customer', 'resolved', 'closed'].map((status) => (
                        <button
                          key={status}
                          type="button"
                          disabled={saving}
                          onClick={() => void save({ status })}
                          aria-pressed={selected.status === status}
                          className={`min-h-11 touch-manipulation rounded-lg border px-3 py-2 text-xs font-bold ${selected.status === status ? 'border-primary bg-primary text-primary-foreground' : 'border-border'}`}
                        >
                          {stageName(status)}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="rounded-xl border border-primary/30 bg-primary/5 p-4 space-y-3">
                    <p className="text-sm font-bold text-foreground">Next step</p>
                    <label className="block space-y-1">
                      <span className="text-xs font-semibold text-muted-foreground">What needs to be done?</span>
                      <input
                        value={nextAction}
                        onChange={(event) => setNextAction(event.target.value)}
                        placeholder="e.g. Call parent back with updated fee balance"
                        className="min-h-11 w-full rounded-lg border border-border bg-background px-3 text-base sm:text-sm"
                      />
                    </label>
                    <div className="flex flex-wrap items-end gap-2">
                      <label className="min-w-[200px] flex-1 space-y-1">
                        <span className="text-xs font-semibold text-muted-foreground">Due date &amp; time (optional)</span>
                        <input
                          type="datetime-local"
                          value={nextActionDue}
                          onChange={(event) => setNextActionDue(event.target.value)}
                          className="min-h-11 w-full rounded-lg border border-border bg-background px-3 text-sm"
                        />
                      </label>
                      <button
                        type="button"
                        disabled={saving || !nextAction.trim()}
                        onClick={() =>
                          void save({
                            nextAction: nextAction.trim(),
                            nextActionDueAt: nextActionDue ? new Date(nextActionDue).toISOString() : null,
                          })
                        }
                        className="min-h-11 touch-manipulation rounded-lg bg-primary px-5 text-sm font-bold text-primary-foreground disabled:opacity-50"
                      >
                        {saving ? 'Saving…' : 'Save next step'}
                      </button>
                    </div>
                  </div>
                </>
              ) : null}
              {selected.incident ? (
                <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm">
                  <p className="font-bold">For the office only</p>
                  <p className="mt-1">
                    Private matter, {selected.incident.risk_level} risk. {stageName(selected.incident.status)}.
                  </p>
                </div>
              ) : null}
              {!canManage && ['resolved', 'closed'].includes(selected.status) ? (
                <div className="rounded-xl border border-border p-4">
                  <p className="font-bold">Did this solve your need?</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {[1, 2, 3, 4, 5].map((value) => (
                      <button
                        key={value}
                        type="button"
                        onClick={() => setScore(value)}
                        className={`min-h-11 min-w-11 touch-manipulation rounded-lg border px-3 py-2 font-bold ${
                          score === value ? 'bg-primary text-primary-foreground' : ''
                        }`}
                      >
                        {value}
                      </button>
                    ))}
                  </div>
                  <textarea
                    value={outcome}
                    onChange={(event) => setOutcome(event.target.value)}
                    placeholder="Tell us what helped or what is missing"
                    className="mt-3 w-full rounded-lg border border-border bg-background p-3 text-sm"
                  />
                  <button
                    type="button"
                    disabled={!score || saving}
                    onClick={() => void save({ satisfactionScore: score, outcome })}
                    className="mt-2 min-h-11 touch-manipulation rounded-lg bg-primary px-4 py-2 text-sm font-bold text-primary-foreground disabled:opacity-50"
                  >
                    {saving ? 'Saving...' : 'Save my answer'}
                  </button>
                </div>
              ) : null}
              <div>
                <h3 className="font-bold">What was said</h3>
                <div className="mt-3 space-y-3">
                  {(selected.events || []).map((event) => (
                    <div key={event.id} className="rounded-xl bg-muted/50 p-4">
                      <p className="text-xs font-bold text-muted-foreground">
                        {directionName(event.direction)}, {channelName(event.channel)}, {new Date(event.created_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                      </p>
                      {event.subject ? <p className="mt-2 font-bold">{event.subject}</p> : null}
                      <p className="mt-2 whitespace-pre-wrap break-words text-sm">{event.body}</p>
                    </div>
                  ))}
                </div>
              </div>
              {selected.delivery?.length ? (
                <div>
                  <h3 className="font-bold">Was it delivered?</h3>
                  <div className="mt-2 space-y-2">
                    {selected.delivery.map((item) => (
                      <p key={item.id} className="rounded-lg bg-muted p-3 text-xs">
                        {channelName(item.channel)}: {stageName(item.status)}, {new Date(item.created_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                      </p>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              Choose a request to read it.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
