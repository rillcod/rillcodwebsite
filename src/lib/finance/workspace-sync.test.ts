// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('sonner', () => ({ toast: { info: vi.fn(), warning: vi.fn(), error: vi.fn() } }));

const S = '11111111-2222-3333-4444-555555555555';
const REG = `rillcod_manual_collection_sheet_${S}_2025_T1`;
const SETT = `rillcod_special_settlement_${S}_2025_primary`;

type Rec = { key: string; payload: unknown; revision: number; deleted: boolean };
let server: Map<string, Rec>;
let failWith: number | null;
let writes: string[];

class MemoryStorage {
  private m = new Map<string, string>();
  get length() { return this.m.size; }
  key(i: number) { return Array.from(this.m.keys())[i] ?? null; }
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) { this.m.set(k, v); }
  removeItem(k: string) { this.m.delete(k); }
}

const reply = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body });

async function load() {
  vi.resetModules();
  const mod = await import('./workspace-sync');
  const { toast } = await import('sonner');
  return { ...mod, toast };
}

beforeEach(() => {
  vi.clearAllMocks();
  server = new Map();
  failWith = null;
  writes = [];
  vi.stubGlobal('localStorage', new MemoryStorage());
  vi.stubGlobal('window', { addEventListener() {} });
  vi.stubGlobal('document', { addEventListener() {}, visibilityState: 'visible' });
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
    if (failWith) return reply(failWith, { error: 'x' });
    const method = init?.method ?? 'GET';
    if (method === 'GET') return reply(200, { data: { records: structuredClone(Array.from(server.values())) } });
    const del = method === 'DELETE';
    const qs = new URL(url, 'http://x').searchParams;
    const body = del ? { key: qs.get('key')!, baseRevision: Number(qs.get('baseRevision')), payload: null } : JSON.parse(init!.body!);
    const cur = server.get(body.key);
    if (cur && cur.revision !== body.baseRevision) return reply(409, { record: structuredClone(cur) });
    const next = { key: body.key, payload: body.payload, revision: (cur?.revision ?? 0) + 1, deleted: del };
    server.set(body.key, next);
    writes.push(`${method} ${body.key}`);
    return reply(200, { data: next });
  }));
});

describe('finance workspace sync', () => {
  it('uploads a register that only existed on this device', async () => {
    localStorage.setItem(REG, JSON.stringify([{ uid: 'a' }]));
    const m = await load();
    await m.hydrateFinanceWorkspace(S);
    expect(server.get(REG)?.payload).toEqual([{ uid: 'a' }]);
    expect(m.getFinanceSyncStatus()).toMatchObject({ state: 'saved', pending: 0 });
  });

  it('merges rows from a second device instead of losing them', async () => {
    server.set(REG, { key: REG, payload: [{ uid: 'a', full_name: 'Ada' }], revision: 4, deleted: false });
    localStorage.setItem(REG, JSON.stringify([{ uid: 'b', full_name: 'Bola' }]));
    const m = await load();
    await m.hydrateFinanceWorkspace(S);
    expect((server.get(REG)?.payload as { uid: string }[]).map((r) => r.uid)).toEqual(['a', 'b']);
  });

  it('never lets defaults written on open replace the saved settlement', async () => {
    server.set(SETT, { key: SETT, payload: { rillcodPct: '65' }, revision: 3, deleted: false });
    const m = await load();
    const replaced = vi.fn();
    m.onFinanceRecordsReplaced(replaced);
    m.financeStore.setItem(SETT, JSON.stringify({ rillcodPct: '70' }));
    await m.hydrateFinanceWorkspace(S);
    expect(server.get(SETT)).toMatchObject({ revision: 3, payload: { rillcodPct: '65' } });
    expect(JSON.parse(localStorage.getItem(SETT)!)).toEqual({ rillcodPct: '65' });
    expect(replaced).toHaveBeenCalled();
    expect(m.toast.warning).not.toHaveBeenCalled();
  });

  it('shows the latest version and says so when someone else changed the record', async () => {
    const m = await load();
    await m.hydrateFinanceWorkspace(S);
    m.financeStore.setItem(REG, JSON.stringify([{ uid: 'a' }]));
    await m.flushFinanceWorkspace();
    server.set(REG, { key: REG, payload: [{ uid: 'theirs' }], revision: 9, deleted: false });
    m.financeStore.setItem(REG, JSON.stringify([{ uid: 'mine' }]));
    await m.flushFinanceWorkspace();
    expect(server.get(REG)?.payload).toEqual([{ uid: 'theirs' }]);
    expect(JSON.parse(localStorage.getItem(REG)!)).toEqual([{ uid: 'theirs' }]);
    expect(m.toast.warning).toHaveBeenCalledOnce();
  });

  it.each([500, 401, 403])('keeps the change waiting when saving fails with %i', async (code) => {
    const m = await load();
    await m.hydrateFinanceWorkspace(S);
    m.financeStore.setItem(REG, JSON.stringify([{ uid: 'a' }]));
    failWith = code;
    await m.flushFinanceWorkspace();
    expect(m.getFinanceSyncStatus()).toMatchObject({ pending: 1 });
    expect(m.getFinanceSyncStatus().state).not.toBe('saved');
    failWith = null;
    await m.flushFinanceWorkspace();
    expect(server.get(REG)?.payload).toEqual([{ uid: 'a' }]);
  });

  it('deletes, and undo brings the record back', async () => {
    const m = await load();
    await m.hydrateFinanceWorkspace(S);
    const raw = JSON.stringify([{ uid: 'a' }]);
    m.financeStore.setItem(REG, raw);
    await m.flushFinanceWorkspace();
    m.financeStore.removeItem(REG);
    await m.flushFinanceWorkspace();
    expect(server.get(REG)?.deleted).toBe(true);
    m.financeStore.setItem(REG, raw);
    await m.flushFinanceWorkspace();
    expect(server.get(REG)).toMatchObject({ deleted: false, payload: [{ uid: 'a' }] });
  });

  it('does not save again when only the link time changed', async () => {
    const m = await load();
    await m.hydrateFinanceWorkspace(S);
    m.financeStore.setItem(SETT, JSON.stringify({ sourceAudits: { 1: { linkedAt: 'a' } } }));
    await m.flushFinanceWorkspace();
    m.financeStore.setItem(SETT, JSON.stringify({ sourceAudits: { 1: { linkedAt: 'b' } } }));
    await m.flushFinanceWorkspace();
    expect(writes).toHaveLength(1);
  });
});
