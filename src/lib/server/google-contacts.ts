import 'server-only';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { shortSchoolName } from '@/lib/classes/naming';
import { planGoogle, planLabels, type GoogleLink, type GooglePerson } from '@/lib/parents/google-contacts';
import { loadPhoneContacts, rememberSaved } from '@/lib/parents/load-phone-contacts';
import { allRows } from '@/lib/supabase/fetch-all-rows';

/** Parents in the Google Contacts of the office, under one label. Google then puts them on every phone with that account. */
const LABEL = 'Rillcod parents';
const SCOPE = 'https://www.googleapis.com/auth/contacts';
const API = 'https://people.googleapis.com/v1';
const RECONNECT = 'Google has stopped the link. Please connect again.';

type Me = { id: string; role: string; school_id: string | null };
export type GoogleResult = { added: number; renamed: number; left: number; total: number };
const id = () => process.env.GOOGLE_CONTACTS_CLIENT_ID || '';
const secret = () => process.env.GOOGLE_CONTACTS_CLIENT_SECRET || '';
export const googleReady = () => Boolean(id() && secret());
const site = () => (process.env.NEXT_PUBLIC_APP_URL || 'https://www.rillcod.com').replace(/\/$/, '');
const backTo = () => `${site()}/api/google-contacts/callback`;
export const googlePage = (said: string) => `${site()}/dashboard/office?workspace=inbox&section=groups&google=${said}`;
const must = <T,>(result: { data: T; error: any }): T => { if (result.error) throw new Error(result.error.message); return result.data; };

const lockKey = () => {
  const own = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!own) throw new Error('The server secret is missing.');
  return createHash('sha256').update(`google-contacts:${own}`).digest();
};
export function lock(text: string): string {
  const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', lockKey(), iv);
  const body = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64url');
}
export function unlock(locked: string): string {
  const all = Buffer.from(locked, 'base64url'), d = createDecipheriv('aes-256-gcm', lockKey(), all.subarray(0, 12));
  d.setAuthTag(all.subarray(12, 28));
  return Buffer.concat([d.update(all.subarray(28)), d.final()]).toString('utf8');
}

export function googleConsentUrl(state: string): string {
  return `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({ client_id: id(), redirect_uri: backTo(), response_type: 'code', scope: `openid email ${SCOPE}`, access_type: 'offline', prompt: 'consent', state })}`;
}

class StoppedByGoogle extends Error {}
class NotReady extends Error {}
async function token(body: Record<string, string>): Promise<any> {
  const res = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({ client_id: id(), client_secret: secret(), ...body }), signal: AbortSignal.timeout(20_000) });
  const json = await res.json().catch(() => ({}));
  if (json.error === 'invalid_grant') throw new StoppedByGoogle(RECONNECT);
  if (!res.ok) throw new Error(`Google did not accept us (${json.error || res.status}).`);
  return json;
}

/** Google sends the person back with a code. Returns what the page should say. */
export async function connectGoogle(db: any, ownerId: string, code: string): Promise<'on' | 'untick' | 'again'> {
  const got = await token({ grant_type: 'authorization_code', code, redirect_uri: backTo() });
  if (!String(got.scope ?? '').split(' ').includes(SCOPE)) return 'untick';
  if (!got.refresh_token) return 'again';
  const claims = JSON.parse(Buffer.from(String(got.id_token ?? '').split('.')[1] || 'e30', 'base64url').toString('utf8') || '{}');
  const email = typeof claims.email === 'string' ? claims.email : null;
  const before = must(await db.from('google_contact_links').select('email').eq('owner_id', ownerId).maybeSingle()) as { email: string | null } | null;
  must(await db.from('google_contact_links').upsert({ owner_id: ownerId, email, locked_key: lock(got.refresh_token), busy_until: null, problem: null, connected_at: new Date().toISOString(), ...(before && before.email === email ? {} : { checked_at: null, last_result: null, labels: {} }) }));
  // Another account has none of the contacts made in the first one.
  if (before && before.email !== email) must(await db.from('google_contact_people').delete().eq('owner_id', ownerId));
  return 'on';
}

/** The contacts stay in Google. We only stop writing there. */
export async function disconnectGoogle(db: any, ownerId: string): Promise<void> {
  const link = must(await db.from('google_contact_links').select('locked_key').eq('owner_id', ownerId).maybeSingle()) as { locked_key: string } | null;
  if (!link) return;
  try { await fetch('https://oauth2.googleapis.com/revoke', { method: 'POST', body: new URLSearchParams({ token: unlock(link.locked_key) }), signal: AbortSignal.timeout(10_000) }); } catch { /* the key is thrown away below in any case */ }
  must(await db.from('google_contact_links').delete().eq('owner_id', ownerId));
}

export async function googleStatus(db: any, ownerId: string) {
  if (!googleReady()) return { ready: false as const };
  const link = must(await db.from('google_contact_links').select('email, checked_at, last_result, problem').eq('owner_id', ownerId).maybeSingle()) as any;
  return { ready: true as const, on: Boolean(link), email: link?.email ?? null, checked_at: link?.checked_at ?? null, result: (link?.last_result ?? null) as GoogleResult | null, problem: link?.problem ?? null };
}

async function callGoogle(access: string, path: string, body?: unknown): Promise<any> {
  const res = await fetch(`${API}/${path}`, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${access}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(45_000) });
  if (res.ok) return res.json();
  const why = await res.json().catch(() => ({}));
  console.error('[google-contacts]', path.split('?')[0], res.status, why?.error?.status);
  if (res.status === 401) throw new StoppedByGoogle(RECONNECT);
  if (res.status === 429) throw new Error('Google asked us to slow down. The rest will follow tonight.');
  if (res.status === 403) throw new Error('Google did not allow it. Check that the People API is switched on, then connect again.');
  throw new NotReady('Google Contacts did not answer as expected. We will try again tonight.');
}
/** A label made a moment ago is not always ready to be filled. */
async function whenReady<T>(work: () => Promise<T>, waits = [2_000, 5_000]): Promise<T> {
  for (const wait of waits) {
    try { return await work(); } catch (cause) { if (!(cause instanceof NotReady)) throw cause; }
    await new Promise((done) => setTimeout(done, wait));
  }
  return work();
}
const parts = <T,>(list: T[], size: number) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

async function everybody(access: string): Promise<GooglePerson[]> {
  const out: GooglePerson[] = [];
  let page = '';
  do {
    const got = await callGoogle(access, `people/me/connections?${new URLSearchParams({ personFields: 'names,phoneNumbers,metadata', pageSize: '1000', ...(page ? { pageToken: page } : {}) })}`);
    out.push(...(got.connections ?? []));
    page = got.nextPageToken ?? '';
  } while (page);
  return out;
}
/** The person's own labels: name by id. */
async function ownLabels(access: string): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  let page = '';
  do {
    const got = await callGoogle(access, `contactGroups?${new URLSearchParams({ pageSize: '1000', ...(page ? { pageToken: page } : {}) })}`);
    for (const g of got.contactGroups ?? []) if (g.groupType !== 'SYSTEM_CONTACT_GROUP') out.set(g.resourceName, g.name);
    page = got.nextPageToken ?? '';
  } while (page);
  return out;
}
async function labelId(access: string, labels: Map<string, string>, name: string): Promise<string> {
  for (const [found, called] of labels) if (called === name) return found;
  const made = (await callGoogle(access, 'contactGroups', { contactGroup: { name } })).resourceName as string;
  labels.set(made, name);
  return made;
}

/** Adds new parents and renames ours. Written down after every step, so a run cut short goes on where it stopped. */
export async function updateGoogle(db: any, me: Me, now = new Date()): Promise<GoogleResult | 'busy' | 'off'> {
  const claimed = must(await db.from('google_contact_links').update({ busy_until: new Date(now.getTime() + 5 * 60_000).toISOString() })
    .eq('owner_id', me.id).or(`busy_until.is.null,busy_until.lt.${now.toISOString()}`).select('locked_key, labels')) as Array<{ locked_key: string; labels: Record<string, string> | null }>;
  if (!claimed.length) return must(await db.from('google_contact_links').select('owner_id').eq('owner_id', me.id).maybeSingle()) ? 'busy' : 'off';
  const finish = async (patch: Record<string, unknown>) => { must(await db.from('google_contact_links').update({ busy_until: null, ...patch }).eq('owner_id', me.id)); };
  try {
    let key = '';
    try { key = unlock(claimed[0].locked_key); } catch { throw new StoppedByGoogle(RECONNECT); }
    const access = (await token({ grant_type: 'refresh_token', refresh_token: key })).access_token as string;
    const book = await loadPhoneContacts(db, me, {});
    // The same rule as the phone file: a doubtful number, or somebody who asked for quiet, is not sent.
    const wanted = book.contacts.filter((c) => c.number === 'fine' && c.onWhatsApp && !c.quiet).map(({ phone, name }) => ({ phone, name }));
    const readLinks = async () => must(await allRows<any>(db.from('google_contact_people').select('phone, resource_name, name, labelled, schools, made_at').eq('owner_id', me.id), 1000, 'phone')) as Array<GoogleLink & { labelled: boolean; schools: string[] }>;
    const [people, links, saves] = await Promise.all([
      everybody(access), readLinks(),
      allRows<any>(db.from('phone_contact_saves').select('phone, name').eq('owner_id', me.id), 1000, 'phone').then(must) as Promise<Array<{ phone: string; name: string }>>,
    ]);
    const plan = planGoogle(wanted, people, links, new Map(saves.map((s) => [s.phone, s.name])), now.getTime());
    const had = new Map(links.map((l) => [l.phone, l]));
    const write = async (rows: Array<{ phone: string; name: string; resourceName: string }>) => {
      if (rows.length) must(await db.from('google_contact_people').upsert(rows.map((r) => ({ owner_id: me.id, phone: r.phone, name: r.name, resource_name: r.resourceName, labelled: had.get(r.phone)?.labelled ?? false, made_at: had.get(r.phone)?.made_at ?? now.toISOString() }))));
    };
    await write(plan.adopt);
    for (const some of parts(plan.create, 200)) {
      const made = await callGoogle(access, 'people:batchCreateContacts', { readMask: 'names', contacts: some.map((c) => ({ contactPerson: { names: [{ givenName: c.name }], phoneNumbers: [{ value: `+${c.phone}`, type: 'mobile' }] } })) });
      // Answers come back in the order they were sent.
      const answers = (made.createdPeople ?? []) as Array<{ person?: { resourceName?: string } }>;
      await write(some.flatMap((c, i) => (answers[i]?.person?.resourceName ? [{ ...c, resourceName: answers[i].person!.resourceName! }] : [])));
    }
    for (const some of parts(plan.rename, 200)) {
      await callGoogle(access, 'people:batchUpdateContacts', { updateMask: 'names', readMask: 'names', contacts: Object.fromEntries(some.map((c) => [c.person.resourceName, { etag: c.person.etag, metadata: c.person.metadata, names: [{ givenName: c.name }] }])) });
      await write(some.map((c) => ({ phone: c.phone, name: c.name, resourceName: c.person.resourceName })));
    }
    // One taken out of Google by hand is not looked for again.
    const inGoogle = new Set(people.map((p) => p.resourceName));
    const after = await readLinks(), there = after.filter((l) => inGoogle.has(l.resource_name) || !had.has(l.phone));
    const unlabelled = there.filter((l) => !l.labelled);
    const homeOf = new Map(book.classes.map((c) => [c.id, c.school_id]));
    const schoolsOf = new Map(book.contacts.map((c) => [c.phone, [...new Set(c.classIds.map((x) => homeOf.get(x)).filter((x): x is string => !!x))]]));
    const moves = planLabels(schoolsOf, there.map((l) => ({ phone: l.phone, schools: l.schools ?? [] })));
    const labels = unlabelled.length || moves.size ? await ownLabels(access) : new Map<string, string>();
    if (unlabelled.length) {
      const label = await labelId(access, labels, LABEL);
      for (const some of parts(unlabelled, 500)) {
        await whenReady(() => callGoogle(access, `${label}/members:modify`, { resourceNamesToAdd: some.map((l) => l.resource_name) }));
        for (const few of parts(some, 100)) must(await db.from('google_contact_people').update({ labelled: true }).eq('owner_id', me.id).in('phone', few.map((l) => l.phone)));
      }
    }
    const kept: Record<string, string> = { ...claimed[0].labels }, linkOf = new Map(there.map((l) => [l.phone, { ...l, schools: [...(l.schools ?? [])] }]));
    for (const school of book.schools) {
      const move = moves.get(school.id);
      if (!move) continue;
      // A label somebody deleted stays deleted.
      if (kept[school.id] && !labels.has(kept[school.id])) continue;
      if (!kept[school.id]) {
        kept[school.id] = await labelId(access, labels, `Rillcod ${school.code} ${shortSchoolName(school.name)}`.trim());
        must(await db.from('google_contact_links').update({ labels: kept }).eq('owner_id', me.id));
      }
      const say = (phones: string[]) => phones.map((x) => linkOf.get(x)!.resource_name);
      for (const some of parts([...move.add.map((phone) => ({ phone, on: true })), ...move.remove.map((phone) => ({ phone, on: false }))], 500)) {
        const add = some.filter((m) => m.on).map((m) => m.phone), remove = some.filter((m) => !m.on).map((m) => m.phone);
        await whenReady(() => callGoogle(access, `${kept[school.id]}/members:modify`, { ...(add.length ? { resourceNamesToAdd: say(add) } : {}), ...(remove.length ? { resourceNamesToRemove: say(remove) } : {}) }));
        const rows = some.map((m) => { const l = linkOf.get(m.phone)!; l.schools = m.on ? [...l.schools, school.id] : l.schools.filter((x) => x !== school.id); return { owner_id: me.id, phone: l.phone, name: l.name, resource_name: l.resource_name, schools: l.schools }; });
        must(await db.from('google_contact_people').upsert(rows));
      }
    }
    // They come to the phone through Google, so the phone file does not offer them again.
    const ours = new Set(after.map((l) => l.phone));
    await rememberSaved(db, me, book, wanted.filter((c) => ours.has(c.phone)).map((c) => c.phone));
    const result: GoogleResult = { added: plan.create.length, renamed: plan.rename.length, left: plan.left, total: wanted.filter((c) => ours.has(c.phone)).length };
    await finish({ problem: null, checked_at: new Date().toISOString(), last_result: result });
    return result;
  } catch (cause) {
    const plain = cause instanceof Error && /^Google|^The rest/.test(cause.message) ? cause.message : 'Google Contacts could not be updated. We will try again tonight.';
    await finish({ problem: plain });
    throw cause instanceof Error && cause.message === plain ? cause : Object.assign(new Error(plain), { cause });
  }
}

/** Every night, for each office account that joined Google. */
export async function updateEveryGoogle(db: any): Promise<void> {
  if (!googleReady()) return;
  const links = must(await db.from('google_contact_links').select('owner_id, problem')) as Array<{ owner_id: string; problem: string | null }>;
  const failed: string[] = [];
  for (const { owner_id, problem } of links) {
    if (problem === RECONNECT) continue;
    const me = must(await db.from('portal_users').select('id, role, school_id, is_active, is_deleted').eq('id', owner_id).maybeSingle()) as any;
    if (!me || me.role !== 'admin' || me.is_active === false || me.is_deleted) continue;
    try { await updateGoogle(db, me); } catch (cause) { failed.push((cause as Error).message); }
  }
  if (failed.length) throw new Error(failed.join(' '));
}
