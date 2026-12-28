import { normalizeWhatsAppPhone } from '@/lib/finance/smart-communication';

/** What Google holds, as the People API gives it. */
export type GooglePerson = {
  resourceName: string; etag?: string; metadata?: unknown;
  names?: Array<{ displayName?: string; givenName?: string }>;
  phoneNumbers?: Array<{ value?: string; canonicalForm?: string }>;
};
export type OurContact = { phone: string; name: string };
/** A Google contact we made, and the name we gave it. */
export type GoogleLink = { phone: string; resource_name: string; name: string; made_at: string };
export type GooglePlan = {
  create: OurContact[];
  rename: Array<OurContact & { person: GooglePerson }>;
  /** Ours already, but not yet written down as ours. */
  adopt: Array<OurContact & { resourceName: string }>;
  /** Already there under a name of their own, or renamed by hand, or taken out by hand. Never touched. */
  left: number;
};

const tidy = (name: string | null | undefined) => String(name ?? '').replace(/\s+/g, ' ').trim();
const shownAs = (p: GooglePerson) => tidy(p.names?.[0]?.displayName || p.names?.[0]?.givenName);
/** Google can take a while to show what was just written. */
const SETTLES = 24 * 3600_000;

/**
 * Decides what to write. Nobody is ever added twice, and nothing a person did by hand is undone:
 * a contact they renamed keeps its name and one they deleted stays deleted.
 */
export function planGoogle(wanted: readonly OurContact[], people: readonly GooglePerson[], links: readonly GoogleLink[], savedNames: ReadonlyMap<string, string>, now: number): GooglePlan {
  const byId = new Map(people.map((p) => [p.resourceName, p]));
  const byPhone = new Map<string, GooglePerson[]>();
  for (const p of people) for (const n of p.phoneNumbers ?? []) {
    const phone = normalizeWhatsAppPhone(n.canonicalForm || n.value || '');
    if (phone) byPhone.set(phone, [...(byPhone.get(phone) ?? []), p]);
  }
  const linkOf = new Map(links.map((l) => [l.phone, l]));
  const plan: GooglePlan = { create: [], rename: [], adopt: [], left: 0 };
  for (const { phone, name } of wanted) {
    const link = linkOf.get(phone), there = byPhone.get(phone) ?? [];
    if (link) {
      const person = byId.get(link.resource_name);
      if (!person) { if (there.length || now - Date.parse(link.made_at) > SETTLES) plan.left += 1; continue; }
      const shown = shownAs(person);
      if (shown === tidy(name)) { if (tidy(link.name) !== shown) plan.adopt.push({ phone, name, resourceName: person.resourceName }); }
      else if (shown === tidy(link.name)) plan.rename.push({ phone, name, person });
      else plan.left += 1;
      continue;
    }
    if (!there.length) { plan.create.push({ phone, name }); continue; }
    const same = there.find((p) => shownAs(p) === tidy(name));
    if (same) { plan.adopt.push({ phone, name, resourceName: same.resourceName }); continue; }
    // Put on the phone by us earlier, under the name we gave then.
    const earlier = savedNames.get(phone) ? there.find((p) => shownAs(p) === tidy(savedNames.get(phone))) : undefined;
    if (earlier) plan.rename.push({ phone, name, person: earlier });
    else plan.left += 1;
  }
  return plan;
}

/** Which parents go under, or come out of, the label of each school. A parent no longer on our list keeps the labels they have. */
export function planLabels(schoolsOf: ReadonlyMap<string, readonly string[]>, links: ReadonlyArray<{ phone: string; schools: readonly string[] }>): Map<string, { add: string[]; remove: string[] }> {
  const out = new Map<string, { add: string[]; remove: string[] }>();
  const at = (school: string) => { const found = out.get(school) ?? { add: [], remove: [] }; out.set(school, found); return found; };
  for (const { phone, schools } of links) {
    const want = schoolsOf.get(phone);
    if (!want) continue;
    for (const s of want) if (!schools.includes(s)) at(s).add.push(phone);
    for (const s of schools) if (!want.includes(s)) at(s).remove.push(phone);
  }
  return out;
}
