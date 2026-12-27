import { createCardForHolder } from '@/lib/cards/issue';
import { allRows } from '@/lib/supabase/fetch-all-rows';

type Person = { id: string; role: string };
/** A first run may have many to make. The rest follow the next night. */
export const MOST_CARDS_IN_ONE_NIGHT = 150;

/**
 * Who should have a card and has never had one: learners, teachers, and parents joined to a child.
 * Somebody whose card was cancelled is left alone, because a person decided that.
 */
export function whoNeedsACard(people: readonly Person[], holders: ReadonlySet<string>, parentsWithAChild: ReadonlySet<string>): Person[] {
  return people.filter((p) => ['student', 'teacher', 'parent'].includes(p.role) && !holders.has(p.id) && (p.role !== 'parent' || parentsWithAChild.has(p.id)));
}

async function read(query: any, what: string): Promise<any[]> {
  const { data, error } = await allRows<any>(query);
  if (error) throw new Error(`${what}: ${error.message}`);
  return data ?? [];
}

export async function makeMissingCards(db: any): Promise<number> {
  const [people, cards, links] = await Promise.all([
    read(db.from('portal_users').select('id, role').in('role', ['student', 'teacher', 'parent']).eq('is_active', true).not('is_deleted', 'is', true).order('id'), 'people'),
    read(db.from('identity_cards').select('id, holder_id').order('id'), 'cards'),
    read(db.from('parent_student_links').select('id, parent_id').order('id'), 'families'),
  ]);
  const need = whoNeedsACard(people, new Set(cards.map((c) => c.holder_id)), new Set(links.map((l) => l.parent_id))).slice(0, MOST_CARDS_IN_ONE_NIGHT);
  let made = 0;
  for (const person of need) {
    // Nobody with no school on record gets a card; the office sees them in Card Studio.
    const done = await createCardForHolder(db, { id: null, role: 'admin', school_ids: [] }, { holder_type: person.role as 'student' | 'teacher' | 'parent', holder_id: person.id, metadata: { source: 'overnight' } });
    if (done.ok) made += 1;
    else if (done.status >= 500) throw new Error(`card: ${done.error}`);
  }
  return made;
}
