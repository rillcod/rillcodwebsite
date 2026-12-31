import { accessCardCodeForStudent } from '@/lib/access-card-code';
import { buildCardConfig, type CardConfig as SavedDesign } from './card-config';
import { buildBulkPrintHtml, openPrintWindow, sortCardHolders, type CardConfig, type CardHolder } from './printCard';
import { readCardResponse } from './read-response';

export type CardPerson = { id: string; full_name?: string | null; grade?: string | null; email?: string | null; temp_password?: string | null };
export type CardRoom = { id: string; className: string; school?: string | null; programme?: string | null };
/** What a person can choose before printing. */
export type CardChoice = { /** Email and password on the card. */ login: boolean; large: boolean; order: 'grade' | 'name' };
export const USUAL_CARDS: CardChoice = { login: true, large: false, order: 'grade' };
type Login = { id: string; school_name?: string | null; email?: string | null; temp_password?: string | null };
export type CardStuff = { design: SavedDesign; logins: Login[] };

/** What each card says. The login comes from the class's own login list, and a name keeps its card without one. */
export function cardHolders(people: readonly CardPerson[], logins: readonly Login[], room: Omit<CardRoom, 'id'>, order: CardChoice['order'] = 'grade'): CardHolder[] {
  const known = new Map(logins.map((one) => [one.id, one]));
  const cards: CardHolder[] = [...new Map(people.map((one) => [one.id, one])).values()].map((one) => ({
    id: one.id, full_name: one.full_name || 'Learner', grade: one.grade || null, section_class: room.className, school_name: room.school || known.get(one.id)?.school_name || 'Rillcod Technologies',
    email: known.get(one.id)?.email ?? one.email ?? null, temp_password: known.get(one.id)?.temp_password ?? one.temp_password ?? null,
    card_code: accessCardCodeForStudent(one.id), role_label: 'Student', badge: null, programme: room.programme ?? null,
  }));
  return order === 'name' ? cards.sort((a, b) => a.full_name.localeCompare(b.full_name)) : sortCardHolders(cards);
}

/** The saved design, with the login left out when only an ID card is wanted. */
export function designFor(design: SavedDesign, choice: Pick<CardChoice, 'login'>): SavedDesign {
  return { ...design, fields: design.fields.map((one) => (one.key === 'email' || one.key === 'password' ? { ...one, visible: choice.login } : one)) };
}

/** The design saved in Card Studio and the logins of the class. */
export async function loadCardStuff(classId: string): Promise<CardStuff> {
  const read = async (url: string, problem: string) => { const res = await readCardResponse(url, { cache: 'no-store' }); if (!res.ok) throw new Error(problem); return res.json(); };
  const [design, list] = await Promise.all([
    read('/api/admin/settings?type=student', 'The card design could not be loaded. Please try again.'),
    read(`/api/classes/${classId}/students?with_credentials=1`, 'The logins could not be loaded. Please try again.'),
  ]);
  return { design: buildCardConfig(design?.config, 'student'), logins: list.students ?? [] };
}

export function cardPaper(stuff: CardStuff, people: readonly CardPerson[], room: CardRoom, choice: CardChoice, more: { look?: 'sheet'; onProgress?: (done: number, total: number) => void } = {}): Promise<string> {
  return buildBulkPrintHtml(cardHolders(people, stuff.logins, room, choice.order), designFor(stuff.design, choice) as unknown as CardConfig, window.location.origin, {
    fixedSize: true, qrHint: 'Scan to verify', title: `${room.className} cards`, large: choice.large, preserveOrder: true, ...more,
  });
}

/**
 * Prints the cards from the class itself. Call it straight from a press: the paper opens on
 * that press, or the browser blocks it. Gives back how many cards could not be put on record.
 */
export async function printClassCards(room: CardRoom, people: readonly CardPerson[], choice: CardChoice = USUAL_CARDS, ready?: CardStuff): Promise<number> {
  if (!people.length) throw new Error('There is nobody to print a card for yet.');
  const paper = window.open('', '_blank');
  const say = (words: string) => { if (paper) { if (paper.closed) throw new Error('Printing was stopped.'); paper.document.body.textContent = words; } };
  try {
    say('Preparing the cards…');
    const [stuff, made] = await Promise.all([
      ready ?? loadCardStuff(room.id),
      // A card with no record behind it cannot be checked later. The server makes only the missing ones.
      fetch('/api/cards/issue-missing', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ holder_type: 'student', holder_ids: people.map((one) => one.id) }) })
        .then((res) => { if (!res.ok) throw new Error('The cards could not be made. Please try again.'); return res.json(); }),
    ]);
    const html = await cardPaper(stuff, people, room, choice, {
      onProgress: (done, total) => say(done < total ? `Preparing the cards: ${done} of ${total}. Please keep this page open.` : 'Almost ready…'),
    });
    openPrintWindow(html, paper ?? undefined);
    return Number(made?.failed) || 0;
  } catch (error) {
    if (paper && !paper.closed) paper.close();
    throw error;
  }
}
