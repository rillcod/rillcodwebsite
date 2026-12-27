/** WhatsApp group links: reading what staff paste, and finding the group a child's parents may join. */

/** WhatsApp copies a whole sentence with the link inside. Keep the link only. */
export function groupLinkFrom(text: unknown): string | null {
  const found = String(text ?? '').match(/https:\/\/(?:chat\.whatsapp\.com|wa\.me)\/[^\s"'<>]+/i)?.[0]?.replace(/[.,)]+$/, '');
  if (!found) return null;
  // "/invite/" with no code after it is an empty link.
  return /^https:\/\/(chat\.whatsapp\.com|wa\.me)\/(invite\/?)?$/i.test(found) ? null : found;
}

export type JoinableGroup = {
  id?: string; name: string; link: string | null; group_type: string | null;
  class_id: string | null; class_name: string | null; school_name: string | null;
};

const same = (value: unknown) => String(value ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
const FOR_FAMILIES = new Set(['class', 'parents', 'announcements', 'general', 'emergency']);

/**
 * The groups one child's parents may join: the groups of the classes the child is in, else a group kept
 * for that class name in the same school, else the school's group for all parents. Staff and learner groups
 * and other schools' groups are never offered.
 */
export function groupsForChild(groups: JoinableGroup[], child: { classIds: string[]; schoolName: string | null; className: string | null }) {
  const open = groups.filter((group) => groupLinkFrom(group.link) && FOR_FAMILIES.has(group.group_type ?? 'general'));
  const out = (list: JoinableGroup[]) => list.map((group) => ({ name: group.class_name || group.name, link: groupLinkFrom(group.link)! }));
  const own = open.filter((group) => group.class_id && child.classIds.includes(group.class_id));
  if (own.length) return out(own);
  const school = same(child.schoolName);
  if (!school) return [];
  const inSchool = open.filter((group) => !group.class_id && same(group.school_name) === school);
  const byName = inSchool.filter((group) => same(group.class_name) && same(group.class_name) === same(child.className));
  if (byName.length) return out(byName);
  return out(inSchool.filter((group) => !group.class_name && ['parents', 'announcements'].includes(group.group_type ?? '')));
}
