import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { addAlsoSaid, addChild, fillBlanks } from '@/lib/crm/first-answer';
import {
  normalizeLegacyPipelineStages,
  repointCrmContactIds,
} from '@/lib/crm/contact-book';

export const dynamic = 'force-dynamic';

function normaliseEmail(email: string | null | undefined): string {
  return (email ?? '').trim().toLowerCase();
}

function normalisePhone(phone: string | null | undefined): string {
  const digits = (phone ?? '').replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

type ContactRow = {
  id: string;
  email: string | null;
  phone: string | null;
  user_id: string | null;
  full_name: string | null;
  school_name: string | null;
  class_name: string | null;
  metadata: unknown;
  created_at: string;
};

/** The first record stays. The later ones fill its gaps, and what they say differently is kept beside it. */
function foldInto(first: ContactRow, later: ContactRow[]) {
  const now = new Date().toISOString();
  let row = { ...first };
  let meta = { ...((first.metadata ?? {}) as Record<string, any>) };
  const patch: Record<string, unknown> = {};
  for (const other of later) {
    const theirs = (other.metadata ?? {}) as Record<string, any>;
    const { fill, differs } = fillBlanks(row as any, { user_id: other.user_id, full_name: other.full_name, email: other.email, phone: other.phone, school_name: other.school_name, class_name: other.class_name });
    Object.assign(patch, fill);
    row = { ...row, ...fill };
    const { user_id: _account, ...said } = differs;
    const children = (Array.isArray(theirs.children) ? theirs.children : []).reduce((list: any[], c: any) => addChild(list, c), meta.children ?? []);
    const forms = [...new Set([...(meta.form_leads ?? []), ...(theirs.form_leads ?? [])])];
    meta = { ...theirs, ...meta, children, form_leads: forms, also_said: [...addAlsoSaid(meta.also_said, said, now), ...(theirs.also_said ?? [])] };
  }
  return { ...patch, metadata: meta, updated_at: now };
}

/**
 * POST /api/crm/dedup — admin only.
 * Merges duplicate customer_contact_book rows, re-points form_leads + crm_* activity,
 * and normalizes legacy pipeline stages to the UI vocabulary.
 */
export async function POST(_req: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const db = createAdminClient();
  const { data: profile } = await db
    .from('portal_users').select('role').eq('id', user.id).single();
  if (!profile || profile.role !== 'admin') {
    return NextResponse.json({ error: 'Forbidden: admin only' }, { status: 403 });
  }

  const { data: allContacts, error: fetchErr } = await db
    .from('customer_contact_book')
    .select('id, user_id, full_name, email, phone, school_name, class_name, metadata, created_at')
    .order('created_at', { ascending: true });

  if (fetchErr) {
    return NextResponse.json({ error: fetchErr.message }, { status: 500 });
  }

  const contacts: ContactRow[] = (allContacts ?? []) as ContactRow[];

  const emailGroups = new Map<string, ContactRow[]>();
  for (const row of contacts) {
    const key = normaliseEmail(row.email);
    if (!key || !key.includes('@')) continue;
    const group = emailGroups.get(key) ?? [];
    group.push(row);
    emailGroups.set(key, group);
  }

  const phoneGroups = new Map<string, ContactRow[]>();
  for (const row of contacts) {
    const key = normalisePhone(row.phone);
    if (!key || key.length < 9) continue;
    const group = phoneGroups.get(key) ?? [];
    group.push(row);
    phoneGroups.set(key, group);
  }

  const survivorMap = new Map<string, string>();
  const stats = {
    merged: 0,
    deleted: 0,
    stages_normalized: 0,
    errors: [] as Array<{ ids: string[]; error: string }>,
  };

  async function processGroup(group: ContactRow[]) {
    if (group.length < 2) return;

    const sorted = [...group].sort((a, b) =>
      new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
    );

    const survivor = sorted[0];
    const dupes = sorted.slice(1);
    const effectiveDupes = dupes.filter((d) => !survivorMap.has(d.id) || survivorMap.get(d.id) === survivor.id);
    if (effectiveDupes.length === 0) return;
    // Two accounts on one phone are two people, such as a mother and a father.
    if (new Set(sorted.map((r) => r.user_id).filter(Boolean)).size > 1) return;

    try {
      const merged = foldInto(survivor, effectiveDupes);
      // Kept safe first, because an email or phone cannot be on two records at once.
      const { error: updateErr } = await db.from('customer_contact_book').update({ metadata: merged.metadata as any }).eq('id', survivor.id);
      if (updateErr) {
        stats.errors.push({ ids: [survivor.id, ...effectiveDupes.map((d) => d.id)], error: updateErr.message });
        return;
      }

      for (const dupe of effectiveDupes) {
        await (db as any)
          .from('form_leads')
          .update({ contact_id: survivor.id })
          .eq('contact_id', dupe.id);

        await repointCrmContactIds(db, dupe.id, survivor.id);

        const { error: delErr } = await db
          .from('customer_contact_book')
          .delete()
          .eq('id', dupe.id);

        if (delErr) {
          stats.errors.push({ ids: [dupe.id], error: delErr.message });
        } else {
          survivorMap.set(dupe.id, survivor.id);
          stats.deleted++;
        }
      }

      const { error: fillErr } = await db.from('customer_contact_book').update(merged as any).eq('id', survivor.id);
      if (fillErr) stats.errors.push({ ids: [survivor.id], error: fillErr.message });
      stats.merged++;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      stats.errors.push({ ids: [survivor.id, ...effectiveDupes.map((d) => d.id)], error: msg });
    }
  }

  for (const group of emailGroups.values()) {
    if (group.length >= 2) await processGroup(group);
  }
  for (const group of phoneGroups.values()) {
    if (group.length >= 2) await processGroup(group);
  }

  try {
    const { updated } = await normalizeLegacyPipelineStages(db);
    stats.stages_normalized = updated;
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    stats.errors.push({ ids: [], error: `stage normalize: ${msg}` });
  }

  return NextResponse.json(stats);
}
