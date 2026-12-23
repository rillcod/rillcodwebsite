/**
 * Finance Document Center — browser ⇄ database sync.
 *
 * The document editors read their working data synchronously from a device copy
 * (localStorage). This module makes the DATABASE the record behind that copy:
 *
 *  - financeStore.setItem / removeItem: write the device copy AND queue a save
 *    (batched, retried, survives reloads and going offline).
 *  - A school is always loaded from the database before anything is sent for it, so an
 *    editor writing its defaults on open can never overwrite the saved record.
 *  - Rows on a device that never synced are merged into the database copy, not replaced.
 *  - Writes are revision-checked. If someone else changed the same record, the latest
 *    version is shown and the person is told — nothing is overwritten silently.
 *
 * Loads and saves run strictly one at a time (runExclusive), so a load can never see a
 * half-finished save. Only keys known to parseWorkspaceKey() sync; preferences stay local.
 */
import { toast } from 'sonner';
import {
  isWorkspaceKey,
  mergeWorkspacePayload,
  parseWorkspaceKey,
  sameWorkspacePayload,
  WORKSPACE_KEY_PREFIXES,
} from './workspace-keys';
import { periodLabel } from '@/lib/billing/doc-coverage';

const META_KEY = 'rillcod_finance_sync_meta_v1';
const QUEUE_KEY = 'rillcod_finance_sync_queue_v1';
const FLUSH_DELAY_MS = 700;
const RETRY_DELAY_MS = 15_000;

const BACKUP_PREFIX = 'rillcod_finance_backup_';
/** Browsers refuse keepalive requests with bodies over 64 KB. */
const KEEPALIVE_MAX_CHARS = 20_000;
const sessionStart = Date.now();

type QueueOp = { op: 'put' | 'delete'; at: number; id: string };

export type FinanceSyncState =
  | 'idle'
  | 'loading'
  | 'saving'
  | 'saved'
  | 'offline'
  | 'readonly';

export interface FinanceSyncStatus {
  state: FinanceSyncState;
  pending: number;
  lastSavedAt: string | null;
  message: string | null;
  schoolId: string | null;
}

let status: FinanceSyncStatus = { state: 'idle', pending: 0, lastSavedAt: null, message: null, schoolId: null };
const listeners = new Set<() => void>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;
const hydratedSchools = new Set<string>();
const replacedListeners = new Set<() => void>();
let lock: Promise<unknown> = Promise.resolve();
let lifecycleBound = false;

function hasWindow() {
  return typeof window !== 'undefined' && typeof localStorage !== 'undefined';
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function parseRaw(raw: string | null): unknown {
  if (raw == null) return undefined;
  try { return JSON.parse(raw); } catch { return undefined; }
}

/** One load or save at a time. */
function runExclusive<T>(fn: () => Promise<T>): Promise<T> {
  const run = lock.then(fn, fn);
  lock = run.catch(() => undefined);
  return run;
}

function writeJson(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full: still in memory */ }
}

const getMeta = () => readJson<Record<string, number>>(META_KEY, {});
const getQueue = () => readJson<Record<string, QueueOp>>(QUEUE_KEY, {});

function setStatus(patch: Partial<FinanceSyncStatus>) {
  status = { ...status, ...patch, pending: Object.keys(getQueue()).length };
  // Editors may save from inside a React state update: notify after it, never during.
  queueMicrotask(() => listeners.forEach((l) => l()));
}

/** Runs when the database replaced records on this device, so open editors must reload. */
export function onFinanceRecordsReplaced(listener: () => void): () => void {
  replacedListeners.add(listener);
  return () => { replacedListeners.delete(listener); };
}

function notifyReplaced() {
  replacedListeners.forEach((l) => l());
}

function setMetaRevision(key: string, revision: number | null) {
  const meta = getMeta();
  if (revision == null) delete meta[key];
  else meta[key] = revision;
  writeJson(META_KEY, meta);
}

function dequeue(key: string, id?: string) {
  const q = getQueue();
  if (!q[key] || (id && q[key].id !== id)) return; // something newer was queued meanwhile
  delete q[key];
  writeJson(QUEUE_KEY, q);
}

export function subscribeFinanceSync(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function getFinanceSyncStatus(): FinanceSyncStatus {
  return status;
}

/** Plain-language name of a record, for messages and the history list. */
export function describeWorkspaceKey(key: string): string {
  const p = parseWorkspaceKey(key);
  if (!p) return 'Record';
  const period = p.academicYear && p.termNumber ? periodLabel(`${p.academicYear}-T${p.termNumber}`) : null;
  const session = p.academicYear ? `${p.academicYear}/${Number(p.academicYear) + 1}` : '';
  const section = p.section
    ? ({ primary: 'Primary', secondary: 'Secondary', junior_secondary: 'Junior Secondary', senior_secondary: 'Senior Secondary' } as Record<string, string>)[p.section] ?? p.section
    : '';
  switch (p.kind) {
    case 'sbs_register': return `Payment register · ${period}`;
    case 'sbs_register_legacy': return `Older payment register · ${period}`;
    case 'sbs_pricing': return 'Fees & pricing';
    case 'settlement_config': return `Split & Settlement · ${section} · ${session}`;
    case 'settlement_template': return 'Settlement template';
    case 'manual_receipts': return `Receipt numbers · ${period}`;
    default: return 'Record';
  }
}

function bindLifecycle() {
  if (lifecycleBound || !hasWindow()) return;
  lifecycleBound = true;
  const flushNow = () => { void flushFinanceWorkspace({ keepalive: true }); };
  window.addEventListener('pagehide', flushNow);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushNow();
  });
  window.addEventListener('online', () => { void flushFinanceWorkspace(); });
}

function scheduleFlush(delay = FLUSH_DELAY_MS) {
  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void flushFinanceWorkspace();
  }, delay);
}

function enqueue(key: string, op: QueueOp['op']) {
  const q = getQueue();
  q[key] = { op, at: Date.now(), id: Math.random().toString(36).slice(2) };
  writeJson(QUEUE_KEY, q);
  bindLifecycle();
  setStatus({ state: 'saving', message: null });
  scheduleFlush();
}

/** Drop-in replacement for localStorage that also saves shared finance records to the database. */
export const financeStore = {
  getItem(key: string): string | null {
    if (!hasWindow()) return null;
    return localStorage.getItem(key);
  },
  setItem(key: string, value: string): void {
    if (!hasWindow()) return;
    const before = localStorage.getItem(key);
    localStorage.setItem(key, value);
    if (before === value || !isWorkspaceKey(key)) return;
    if (before != null && sameWorkspacePayload(parseRaw(before), parseRaw(value))) return;
    enqueue(key, 'put');
  },
  removeItem(key: string): void {
    if (!hasWindow()) return;
    const had = localStorage.getItem(key) != null;
    localStorage.removeItem(key);
    if (had && isWorkspaceKey(key)) enqueue(key, 'delete');
  },
};

interface ServerRecord {
  key: string;
  payload: unknown;
  revision: number;
  deleted: boolean;
  updatedAt: string;
  updatedByName: string | null;
}

/** Put the database version on this device, keeping a device-only backup of what it replaced. */
function adoptServerCopy(record: ServerRecord) {
  const local = localStorage.getItem(record.key);
  if (local != null) {
    try { localStorage.setItem(BACKUP_PREFIX + record.key, local); } catch { /* best effort */ }
  }
  if (record.deleted) localStorage.removeItem(record.key);
  else localStorage.setItem(record.key, JSON.stringify(record.payload));
  setMetaRevision(record.key, record.revision);
}

function tellConflict(record: ServerRecord) {
  const who = record.updatedByName ? ` by ${record.updatedByName}` : '';
  toast.warning(`${describeWorkspaceKey(record.key)} was ${record.deleted ? 'deleted' : 'changed'}${who} while you were editing.`, {
    description: 'Your last change to it was not saved. The latest version is now showing — please enter your change again.',
    duration: 12_000,
  });
}

type SendOutcome = 'done' | 'replaced' | 'retry' | 'signin' | 'readonly';

async function sendOne(key: string, entry: QueueOp, keepalive: boolean): Promise<SendOutcome> {
  const base = getMeta()[key] ?? null;
  const raw = localStorage.getItem(key);
  const payload = parseRaw(raw);
  const isDelete = entry.op === 'delete' || payload === undefined;
  if (isDelete && base == null) return 'done'; // never reached the database

  let res: Response;
  try {
    if (isDelete) {
      const qs = new URLSearchParams({ key, baseRevision: String(base) });
      res = await fetch(`/api/finance/workspace?${qs}`, { method: 'DELETE', keepalive });
    } else {
      const body = JSON.stringify({ key, payload, baseRevision: base });
      res = await fetch('/api/finance/workspace', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body,
        keepalive: keepalive && body.length < KEEPALIVE_MAX_CHARS,
      });
    }
  } catch {
    return 'retry';
  }

  const json = await res.json().catch(() => ({} as any));
  if (res.ok) {
    if (json?.data?.revision) setMetaRevision(key, json.data.revision);
    return 'done';
  }
  if (res.status === 404 && isDelete) return 'done';
  if (res.status === 409 && json?.record) {
    const record = json.record as ServerRecord;
    // Same content already saved (e.g. from another tab): not a conflict.
    if (!isDelete && !record.deleted && sameWorkspacePayload(payload, record.payload)) {
      setMetaRevision(key, record.revision);
      return 'done';
    }
    adoptServerCopy(record);
    tellConflict(record);
    return 'replaced';
  }
  if (res.status === 401) return 'signin';
  if (res.status === 403) return 'readonly';
  if (res.status === 400 || res.status === 413) {
    toast.error(`${describeWorkspaceKey(key)} could not be saved: ${json?.error || 'invalid data'}.`);
    return 'done';
  }
  return 'retry';
}

type PullOutcome = { outcome: 'ok' | 'retry' | 'signin' | 'readonly'; changed: number };

/** Load one school's records into the device copy. Call only inside runExclusive. */
async function pullSchool(schoolId: string): Promise<PullOutcome> {
  let records: ServerRecord[];
  try {
    const res = await fetch(`/api/finance/workspace?schoolId=${encodeURIComponent(schoolId)}`, { cache: 'no-store' });
    if (res.status === 401) return { outcome: 'signin', changed: 0 };
    if (res.status === 403) return { outcome: 'readonly', changed: 0 };
    if (!res.ok) return { outcome: 'retry', changed: 0 };
    const json = await res.json();
    records = (json?.data?.records ?? []) as ServerRecord[];
  } catch {
    return { outcome: 'retry', changed: 0 };
  }

  // No awaits below: edits made while loading are already in the queue and handled here.
  const onServer = new Set<string>();
  let changed = 0;
  for (const rec of records) {
    const parsed = parseWorkspaceKey(rec.key);
    if (!parsed) continue;
    onServer.add(rec.key);
    const raw = localStorage.getItem(rec.key);
    const local = parseRaw(raw);
    const known = getMeta()[rec.key];
    const queued = getQueue()[rec.key];
    const same = rec.deleted ? raw == null : local !== undefined && sameWorkspacePayload(local, rec.payload);

    if (same) {
      setMetaRevision(rec.key, rec.revision);
      dequeue(rec.key);
      continue;
    }
    if (queued && known === rec.revision) continue; // a real local change, about to be sent
    if (known == null && local !== undefined && !rec.deleted) {
      // This device has its own never-synced copy: keep its extra rows.
      const merged = mergeWorkspacePayload(parsed.kind, rec.payload, local);
      if (!sameWorkspacePayload(merged, rec.payload)) {
        localStorage.setItem(rec.key, JSON.stringify(merged));
        setMetaRevision(rec.key, rec.revision);
        enqueue(rec.key, 'put');
        changed++;
        continue;
      }
    }
    adoptServerCopy(rec);
    changed++;
    if (queued) {
      dequeue(rec.key);
      // Settlement recalculates itself when opened; that is not somebody's lost edit.
      if (known != null && (parsed.kind !== 'settlement_config' || queued.at < sessionStart)) tellConflict(rec);
    }
  }

  // On this device but never in the database: upload it.
  let uploading = 0;
  for (const key of localKeysForSchool(schoolId)) {
    if (onServer.has(key)) continue;
    const raw = localStorage.getItem(key);
    if (raw == null || raw === '[]' || raw === '{}') continue;
    setMetaRevision(key, null);
    if (!getQueue()[key]) enqueue(key, 'put');
    if (parseWorkspaceKey(key)?.kind !== 'settlement_config') uploading++;
  }
  if (uploading > 0 && !hydratedSchools.has(schoolId)) {
    toast.info(`Saving ${uploading} record${uploading === 1 ? '' : 's'} from this device to the database…`);
  }
  hydratedSchools.add(schoolId);
  return { outcome: 'ok', changed };
}

function showOutcome(outcome: SendOutcome | PullOutcome['outcome']) {
  if (outcome === 'readonly') {
    setStatus({ state: 'readonly', message: 'You can view these records, but changes for this school are not saved.' });
  } else if (outcome === 'signin') {
    setStatus({ state: 'offline', message: 'Please sign in again. Your changes are safe on this device and will save after that.' });
    scheduleFlush(RETRY_DELAY_MS);
  } else if (outcome === 'retry') {
    setStatus({ state: 'offline', message: 'Not saved to the database yet. Your changes are kept on this device and will save automatically.' });
    scheduleFlush(RETRY_DELAY_MS);
  } else if (Object.keys(getQueue()).length === 0) {
    setStatus({ state: 'saved', lastSavedAt: new Date().toISOString(), message: null });
  }
}

async function flushInner(keepalive: boolean): Promise<void> {
  let worst: SendOutcome = 'done';
  let replaced = false;
  const note = (o: SendOutcome) => {
    const rank: SendOutcome[] = ['done', 'replaced', 'readonly', 'retry', 'signin'];
    if (rank.indexOf(o) > rank.indexOf(worst)) worst = o;
  };

  const blocked = new Set<string>();
  const schools = new Set(Object.keys(getQueue()).map((k) => parseWorkspaceKey(k)?.schoolId).filter((v): v is string => Boolean(v)));
  for (const schoolId of schools) {
    if (hydratedSchools.has(schoolId)) continue;
    const pulled = await pullSchool(schoolId);
    if (pulled.changed > 0) replaced = true;
    if (pulled.outcome !== 'ok') { blocked.add(schoolId); note(pulled.outcome); }
  }

  for (const [key, entry] of Object.entries(getQueue())) {
    const schoolId = parseWorkspaceKey(key)?.schoolId;
    if (!schoolId) { dequeue(key, entry.id); continue; }
    if (blocked.has(schoolId)) continue;
    const outcome = await sendOne(key, entry, keepalive);
    note(outcome);
    if (outcome === 'replaced') { replaced = true; dequeue(key); }
    else if (outcome === 'done') dequeue(key, entry.id);
    // retry / signin / readonly: stays queued, nothing is thrown away
  }

  showOutcome(worst);
  if (replaced) notifyReplaced();
}

/** Send every waiting change to the database. Safe to call any time. */
export function flushFinanceWorkspace(opts: { keepalive?: boolean } = {}): Promise<void> {
  if (!hasWindow() || Object.keys(getQueue()).length === 0) return Promise.resolve();
  return runExclusive(async () => {
    setStatus({ state: 'saving', message: null });
    await flushInner(Boolean(opts.keepalive));
  });
}

function localKeysForSchool(schoolId: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (!k || !WORKSPACE_KEY_PREFIXES.some((p) => k.startsWith(p))) continue;
    if (parseWorkspaceKey(k)?.schoolId === schoolId) out.push(k);
  }
  return out;
}

/** Load the latest records for a school, then send anything waiting on this device. */
export function hydrateFinanceWorkspace(rawSchoolId: string): Promise<void> {
  if (!hasWindow() || !rawSchoolId) return Promise.resolve();
  const schoolId = rawSchoolId.toLowerCase();
  bindLifecycle();
  return runExclusive(async () => {
    setStatus({ state: 'loading', schoolId, message: null });
    const pulled = await pullSchool(schoolId);
    if (pulled.changed > 0) notifyReplaced();
    if (pulled.outcome !== 'ok') { showOutcome(pulled.outcome); return; }
    await flushInner(false);
  });
}

export interface WorkspaceRecordSummary {
  key: string;
  label: string;
  kind: string;
  academicYear: string | null;
  termNumber: string | null;
  rowCount: number;
  totalAmount: number;
  revision: number;
  updatedAt: string;
  updatedByName: string | null;
  deleted: boolean;
}

export async function listFinanceWorkspaceRecords(schoolId: string): Promise<WorkspaceRecordSummary[]> {
  const res = await fetch(`/api/finance/workspace?schoolId=${encodeURIComponent(schoolId)}`, { cache: 'no-store' });
  const json = await res.json().catch(() => ({} as any));
  if (!res.ok) throw new Error(json?.error || 'Could not load saved records');
  return ((json?.data?.records ?? []) as any[]).map((r) => ({
    key: r.key,
    label: describeWorkspaceKey(r.key),
    kind: r.kind,
    academicYear: r.academicYear,
    termNumber: r.termNumber,
    rowCount: r.rowCount,
    totalAmount: r.totalAmount,
    revision: r.revision,
    updatedAt: r.updatedAt,
    updatedByName: r.updatedByName,
    deleted: r.deleted,
  }));
}
