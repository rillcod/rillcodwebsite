/** One school on the page of groups: how many children have a parent we can reach, and the one thing to do next. */
export type SchoolLine = {
  id: string; name: string; code: string;
  /** Children on the class lists, and those with a parent's number. */
  learners: number; reached: number;
  /** Parents, each once, and how many are in the school's group. */
  parents: number; inNow: number;
  group: boolean; join: string | null;
  /** Parents who used the join link and wait for a yes. */
  asked: number;
};
export type SchoolStep = { key: 'yes' | 'invite' | 'make' | 'add' | 'done'; says: string };

const parents = (n: number) => `${n} parent${n === 1 ? '' : 's'}`;

export function nextForSchool(s: SchoolLine): SchoolStep {
  const missing = s.learners - s.reached, toAdd = Math.max(0, s.parents - s.inNow);
  if (s.asked) return { key: 'yes', says: `${parents(s.asked)} gave a number. Say yes or no.` };
  if (!s.parents) return { key: 'invite', says: s.learners ? 'No parent number yet. Send the invite.' : 'No children on the class lists.' };
  if (!s.group && !s.inNow) return { key: 'make', says: `Make the group with ${parents(s.parents)}.` };
  if (toAdd) return { key: 'add', says: `Add ${parents(toAdd)} to the group.` };
  if (missing) return { key: 'invite', says: `Send the invite for the ${missing} with no number.` };
  return { key: 'done', says: 'Everyone is in.' };
}

/** Somebody waiting for an answer comes first, then the school with the most parents missing. */
export const orderSchools = (list: readonly SchoolLine[]) =>
  [...list].sort((a, b) => Number(b.asked > 0) - Number(a.asked > 0) || (b.learners - b.reached) - (a.learners - a.reached) || a.name.localeCompare(b.name));

const safe = (text: string) => text.replace(/[&<>"]/g, (x) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[x]!);
export type Invite = { /** What parents read at the top. */ name: string; square: string; address: string; kind: 'school' | 'class' };

/** Five small notes on a page, one for each child's bag. */
export function bagNotes(one: Invite): string {
  const note = `<div class="n"><img src="${one.square}" alt=""><div><b>${safe(one.name)}</b><p>Dear parent, please join the WhatsApp group of your child’s ${one.kind}. Scan this with your phone camera, or open</p><p class="a">${safe(one.address)}</p><p>No phone camera? Write your WhatsApp number and email here and send it back.</p><p class="l">Child: ______________ Number: ______________ Email: ______________</p></div></div>`;
  return `<!doctype html><html><head><meta charset="utf-8"><title>${safe(one.name)}</title><style>@page{size:A4;margin:10mm}body{margin:0;font:10.5pt/1.35 Arial,sans-serif;color:#000}.n{display:flex;gap:6mm;align-items:center;height:54mm;border-bottom:1px dashed #777;break-inside:avoid;box-sizing:border-box}.n img{width:42mm;height:42mm}.n b{font-size:13pt}.n p{margin:1.5mm 0 0}.a{font-weight:bold;font-size:13pt}.l{margin-top:4mm!important}</style></head><body>${note.repeat(5)}</body></html>`;
}

/** One page for the wall or gate of each school. Black on white, so any printer will do. */
export function wallNotices(list: readonly Invite[], logo: string): string {
  const page = (one: Invite) => `<section><img class="logo" src="${safe(logo)}" alt="Rillcod Technologies"><h1>Rillcod parents, please join us</h1><h2>${safe(one.name.replace(/ Rillcod Parents$/, ''))}</h2><img class="q" src="${one.square}" alt=""><p class="a">${safe(one.address)}</p><ol><li>Point your phone camera at the square and tap the link.</li><li>Type your child’s name, your name and your WhatsApp number.</li><li>We add you to the parents’ WhatsApp group.</li></ol><p class="w">You will get news about lessons, your child’s work and results. In a WhatsApp group, the other parents can see your number.</p></section>`;
  return `<!doctype html><html><head><meta charset="utf-8"><title>${safe(list.length === 1 ? list[0].name : 'Notices for schools')}</title><style>@page{size:A4;margin:14mm}body{margin:0;font:15pt/1.45 Arial,sans-serif;color:#000}section{box-sizing:border-box;height:266mm;text-align:center;break-after:page;overflow:hidden}section:last-child{break-after:auto}.logo{height:20mm;max-width:70mm;object-fit:contain}h1{font-size:30pt;line-height:1.15;margin:5mm 0 2mm}h2{font-size:19pt;line-height:1.25;margin:0 0 5mm}.q{width:96mm;height:96mm}.a{font-size:19pt;font-weight:bold;margin:2mm 0 5mm}ol{display:inline-block;text-align:left;margin:0;padding-left:8mm}li{margin:1.5mm 0}.w{font-size:12pt;margin:6mm auto 0;max-width:150mm}</style></head><body>${list.map(page).join('')}</body></html>`;
}
