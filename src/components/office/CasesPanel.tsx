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
    active: 'Active',
    all: 'All',
    open: 'Open',
    reopened: 'Needs help again',
    in_progress: 'Being handled',
    pending_customer: 'Waiting for customer',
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
  stage === 'all' || (stage === 'active' ? !FINISHED.includes(row.status) : row.status === stage);
const isLate = (row: CaseRow) =>
  !FINISHED.includes(row.status) && !!row.next_action_due_at && new Date(row.next_action_due_at).getTime() < Date.now();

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
      {!embedded ? (
        <header>
          <p className="text-xs font-black uppercase tracking-widest text-primary">Help requests</p>
          <h1 className="mt-2 text-3xl font-black">One place for every conversation</h1>
          <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
            Choose a person and item, read the complete history, choose the real staff owner, and follow the clearly marked
            next step.
          </p>
        </header>
      ) : (
        <div className="hidden space-y-2 lg:block">
          <p className="text-sm text-muted-foreground">
            Choose a person and item, assign the staff owner, and complete the next step.
          </p>
          {office?.duty ? (
            <p className="rounded-xl border border-border bg-muted/40 px-4 py-3 text-xs text-muted-foreground">
              Current duty owner:{' '}
              <span className="font-bold text-foreground">{office.duty.primaryName || 'Admin review'}</span>
              {office.summary && office.summary.unassigned > 0 ? (
                <>
                  {' '}
                  · {office.summary.unassigned} unassigned — assign them here so Desk stays clear.
                </>
              ) : null}
            </p>
          ) : null}
        </div>
      )}
      <section className={embedded ? 'hidden rounded-xl border border-blue-500/20 bg-blue-500/5 p-3 lg:block' : 'rounded-2xl border border-blue-500/25 bg-blue-500/5 p-4'}>
        {embedded ? (
          <details className="group">
            <summary className="cursor-pointer list-none font-bold text-sm [&::-webkit-details-marker]:hidden">
              Quick routine <span className="text-muted-foreground font-normal">— tap to expand</span>
            </summary>
            <p className="mt-2 text-sm text-muted-foreground">
              Open Active → pick the oldest → assign a staff owner → complete the next step → update the stage.
            </p>
          </details>
        ) : (
          <>
            <p className="font-black">Simple daily routine</p>
            <p className="mt-1 text-sm text-muted-foreground">
              1. Open Active. 2. Choose the oldest request. 3. Choose a teacher or administrator. 4. Complete “What must happen
              next?” 5. Update the stage. Private requests stay with approved administrators.
            </p>
          </>
        )}
      </section>
      {error ? (
        <p role="alert" className="rounded-xl bg-red-500/10 p-3 text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      ) : null}
      {role === 'admin' && selectedIds.length ? (
        <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-primary/30 bg-primary/5 p-4">
          <p className="w-full text-sm font-black">{selectedIds.length} selected</p>
          <label className="min-w-[220px] flex-1 space-y-1">
            <span className="text-xs font-black uppercase text-muted-foreground">Assign all to</span>
            <select
              value={bulkAssignTo}
              onChange={(event) => setBulkAssignTo(event.target.value)}
              className="min-h-11 w-full rounded-xl border border-border bg-background p-3 text-sm"
            >
              <option value="">Choose staff owner</option>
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
            className="min-h-11 rounded-xl bg-primary px-4 py-2 text-sm font-black text-primary-foreground disabled:opacity-50"
          >
            {bulkWorking ? 'Assigning…' : 'Bulk assign'}
          </button>
          <button
            type="button"
            onClick={() => setSelectedIds([])}
            className="min-h-11 rounded-xl border border-border px-4 py-2 text-sm font-black"
          >
            Clear
          </button>
        </div>
      ) : null}
      <div className={`-mx-1 gap-2 overflow-x-auto px-1 pb-1 scrollbar-hide ${selected ? 'hidden lg:flex' : 'flex'}`}>
        {['active', 'open', 'reopened', 'in_progress', 'pending_customer', 'resolved', 'closed', 'all'].map((value) => (
          <button
            key={value}
            type="button"
            onClick={() => setFilter(value)}
            className={`min-h-11 shrink-0 touch-manipulation rounded-full px-3 py-2 text-xs font-black ${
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
        <div className={`min-w-0 space-y-3 ${selected ? 'hidden lg:block' : ''}`}>
          {visible.map((row) => (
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
                className="block min-h-11 min-w-0 flex-1 touch-manipulation rounded-2xl border border-border bg-card p-4 text-left active:border-primary/50"
              >
              <div className="flex justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[11px] font-black uppercase text-muted-foreground">
                    {(row.channels || []).map(channelName).join(' + ') || 'Office message'}
                  </p>
                  <h2 className="mt-1 break-words font-bold">
                    {row.requester_name || 'Customer'} — {row.subject}
                  </h2>
                  <p className="mt-2 text-xs text-muted-foreground">
                    Staff owner: {row.assigned_name || 'Not assigned yet'} | Updated {new Date(row.updated_at).toLocaleString()}
                  </p>
                  {isLate(row) ? <p className="mt-2 text-sm font-semibold text-rose-700 dark:text-rose-300">Late: due {new Date(row.next_action_due_at!).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</p> : null}
                  <p className="mt-3 text-xs font-bold text-primary">Do next: {row.next_action || 'Review and respond'}</p>
                </div>
                <span className="h-fit shrink-0 rounded-full bg-muted px-3 py-1 text-xs font-black">{stageName(row.status)}</span>
              </div>
              </button>
            </div>
          ))}
          {visible.length === 0 ? (
            <p className="rounded-2xl border border-dashed p-8 text-center text-sm text-muted-foreground">
              {loading ? 'Loading requests…' : search ? 'No request matches that search.' : 'Nothing needs attention in this view.'}
            </p>
          ) : null}
        </div>
        <div ref={detail} className={`min-w-0 scroll-mt-20 rounded-2xl border border-border bg-card p-4 sm:p-5 ${selected ? '' : 'hidden lg:block'}`}>
          {selected ? (
            <div className="space-y-5">
              <button type="button" onClick={closeCase} className="min-h-11 touch-manipulation rounded-xl border border-border px-4 text-sm font-semibold lg:hidden">Back to the list</button>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-black uppercase text-primary">{selected.requester_name || 'Customer'}</p>
                  <h2 className="mt-1 break-words text-xl font-bold sm:text-2xl">{selected.subject}</h2>
                  <p className="mt-2 text-xs font-bold text-muted-foreground">
                    Staff owner: {selected.assigned_name || 'Not assigned yet'}
                    {selected.restricted ? ' | Private — administrator only' : ''}
                  </p>
                </div>
                <span className="rounded-full bg-muted px-3 py-1 text-xs font-black uppercase">{selected.priority}</span>
              </div>
              {canManage ? (
                <>
                  {role === 'admin' ? (
                    <div>
                      <label className="text-xs font-black uppercase text-muted-foreground">Choose the real staff owner</label>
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
                      <p className="mt-1 text-xs text-muted-foreground">
                        Give normal class and learning work to the responsible teacher. Keep private, finance, access, and
                        exception work with the administrator.
                      </p>
                      {!selected.assigned_to && office?.duty?.primaryId ? (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void save({ assignedTo: office.duty!.primaryId })}
                          className="mt-3 min-h-11 touch-manipulation rounded-xl bg-primary px-4 py-2 text-sm font-black text-primary-foreground"
                        >
                          Assign to duty owner ({office.duty.primaryName || 'on duty'})
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                  <div>
                    <p className="text-xs font-black uppercase text-muted-foreground">Choose the current stage</p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {['reopened', 'in_progress', 'pending_customer', 'resolved', 'closed'].map((status) => (
                        <button
                          key={status}
                          type="button"
                          disabled={saving}
                          onClick={() => void save({ status })}
                          aria-pressed={selected.status === status}
                          className={`min-h-11 touch-manipulation rounded-lg border px-3 py-2 text-xs font-black ${selected.status === status ? 'border-primary bg-primary text-primary-foreground' : 'border-border'}`}
                        >
                          {stageName(status)}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="rounded-xl border border-primary/30 bg-primary/5 p-4">
                    <p className="font-black">What must happen next?</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Write one clear action so the next staff member knows exactly what to do.
                    </p>
                    <input
                      value={nextAction}
                      onChange={(event) => setNextAction(event.target.value)}
                      className="mt-3 min-h-11 w-full rounded-lg border border-border bg-background p-3 text-sm"
                    />
                    <input
                      type="datetime-local"
                      value={nextActionDue}
                      onChange={(event) => setNextActionDue(event.target.value)}
                      className="mt-2 min-h-11 w-full rounded-lg border border-border bg-background p-3 text-sm sm:w-auto"
                    />
                    <button
                      type="button"
                      disabled={saving || !nextAction.trim()}
                      onClick={() =>
                        void save({
                          nextAction: nextAction.trim(),
                          nextActionDueAt: nextActionDue ? new Date(nextActionDue).toISOString() : null,
                        })
                      }
                      className="mt-2 min-h-11 touch-manipulation rounded-lg bg-primary px-4 py-3 text-sm font-black text-primary-foreground"
                    >
                      {saving ? 'Saving...' : 'Save next step'}
                    </button>
                  </div>
                </>
              ) : null}
              {selected.incident ? (
                <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm">
                  <p className="font-black">Administrator attention required</p>
                  <p className="mt-1">
                    This is private {selected.incident.risk_level}-risk work. Status: {stageName(selected.incident.status)}.
                  </p>
                </div>
              ) : null}
              {!canManage && ['resolved', 'closed'].includes(selected.status) ? (
                <div className="rounded-xl border border-border p-4">
                  <p className="font-black">Did this solve your need?</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {[1, 2, 3, 4, 5].map((value) => (
                      <button
                        key={value}
                        type="button"
                        onClick={() => setScore(value)}
                        className={`min-h-11 min-w-11 touch-manipulation rounded-lg border px-3 py-2 font-black ${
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
                    className="mt-2 min-h-11 touch-manipulation rounded-lg bg-primary px-4 py-2 text-sm font-black text-primary-foreground disabled:opacity-50"
                  >
                    {saving ? 'Saving...' : 'Save my answer'}
                  </button>
                </div>
              ) : null}
              <div>
                <h3 className="font-black">Conversation history</h3>
                <div className="mt-3 space-y-3">
                  {(selected.events || []).map((event) => (
                    <div key={event.id} className="rounded-xl bg-muted/50 p-4">
                      <p className="text-[11px] font-black uppercase text-muted-foreground">
                        {channelName(event.channel)} | {directionName(event.direction)} |{' '}
                        {new Date(event.created_at).toLocaleString()}
                      </p>
                      {event.subject ? <p className="mt-2 font-bold">{event.subject}</p> : null}
                      <p className="mt-2 whitespace-pre-wrap break-words text-sm">{event.body}</p>
                    </div>
                  ))}
                </div>
              </div>
              {selected.delivery?.length ? (
                <div>
                  <h3 className="font-black">Was it delivered?</h3>
                  <div className="mt-2 space-y-2">
                    {selected.delivery.map((item) => (
                      <p key={item.id} className="rounded-lg bg-muted p-3 text-xs">
                        {channelName(item.channel)} | {stageName(item.status)} | {new Date(item.created_at).toLocaleString()}
                      </p>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              Choose a person and item on the left. The full history and next step will appear here.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
