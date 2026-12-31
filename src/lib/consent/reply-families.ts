import { childOnForm, childToday, isBehind } from '@/lib/consent/child-on-form';
import { placeLearner } from '@/lib/classes/place-learner';
import type { PromotionClassRow } from '@/lib/classes/class-promotion';
import { schoolsOfForm } from '@/lib/consent/typed-school';
import { formFamilies, type Learner, type Lead, type Parent } from '@/lib/parents/form-families';
import { startingPoint, type StartAnswers, type StartingPoint } from '@/lib/consent/starting-point';
import { nameWords, rankLearners, sharedNames } from '@/lib/students/learner-match';

/**
 * Every child on a form who has not reached their place yet, with the one thing left to do.
 *   join: we have a learner who looks like them. Held names the parent who already has them.
 *   add:  nobody in that school has this name, so they are new.
 */
export type ReplyLearner = { id: string; name: string; grade: string | null; classId: string | null; className: string | null; heldBy: string | null;
  /** The class the form puts them in now, when our record is still behind it. */ shouldBe: string | null };
export type ReplyChild = {
  key: string; leadId: string; formId: string | null; childIndex: number; formTitle: string; schoolId: string; schoolName: string; sentOn: string;
  childName: string; /** Today, not on the day the form was sent. */ grade: string | null; age: number | null; typedClass: string; gender: string;
  parentName: string; phone: string; email: string; hasAccount: boolean;
  /** Where the assessment says they start. */ start: StartingPoint | null; note: string;
  does: 'join' | 'add'; /** The system joins this one by itself tonight. */ alone: boolean;
  looksLike: ReplyLearner[]; classId: string | null; classes: Array<{ id: string; name: string; fits: boolean }>;
};

type FormLead = Lead & { matched_student_id?: string | null; form_id?: string | null; status?: string | null; submitted_at?: string | null; consent_forms?: { title: string } | null };
type World = {
  leads: readonly FormLead[]; learners: ReadonlyArray<Learner & { class_id?: string | null }>; parents: readonly Parent[];
  heldBy: ReadonlyMap<string, string>; closed: ReadonlySet<string>; refused: ReadonlySet<string>; joinedAlone: ReadonlySet<string>;
};

export function waitingChildren(world: World, classes: PromotionClassRow[], schools: ReadonlyMap<string, string>): ReplyChild[] {
  const families = formFamilies(world);
  const alone = new Set(families.filter((f) => f.sure).map((f) => `${f.leadId}:${f.childIndex}`));
  const rivals = new Map(families.map((f) => [`${f.leadId}:${f.childIndex}`, f.rival?.id]));
  const className = new Map(classes.map((c) => [c.id, c.name ?? null]));
  const parentName = new Map(world.parents.map((p) => [p.id, p.full_name || p.email || 'Another parent']));
  const bySchool = new Map<string, Array<Learner & { class_id?: string | null }>>();
  for (const l of world.learners) if (l.school_id) bySchool.set(l.school_id, [...(bySchool.get(l.school_id) ?? []), l]);

  const out: ReplyChild[] = [];
  // The newest form speaks for a child whose parent sent it more than once.
  const asked = new Set<string>();
  for (const lead of [...world.leads].sort((a, b) => String(b.submitted_at).localeCompare(String(a.submitted_at)))) {
    const schoolId = lead.school_id ?? lead.matched_school_id;
    if (!schoolId || lead.status === 'lost') continue;
    const rd = lead.response_data ?? {};
    const other = lead.matched_school_id && lead.matched_school_id !== schoolId ? schools.get(lead.matched_school_id) : '';
    const parent = String(rd.parent_email || lead.email || rd.parent_whatsapp || lead.id).trim().toLowerCase();
    const count = Array.isArray(rd.children) && rd.children.length ? rd.children.length : 1;
    const mine = Array.from({ length: count }, (_, i) => childOnForm(rd, i));
    const nameKey = (name: string) => `${schoolId}:${parent}:${nameWords(name).sort().join(' ')}`;
    // A name written twice on one form is one child.
    mine.forEach((c, i) => { if (world.closed.has(`${lead.id}:${i}`) || (i === 0 && lead.matched_student_id)) asked.add(nameKey(c.name)); });

    mine.forEach((child, i) => {
      const key = nameKey(child.name);
      if (!nameWords(child.name).length || asked.has(key)) return;
      asked.add(key);
      const today = childToday(child, lead.submitted_at);
      const { grade } = today;
      const pool = schoolsOfForm(lead).flatMap((id) => bySchool.get(id) ?? []).filter((l) => !world.refused.has(`${lead.id}:${l.id}`));
      const ranked = rankLearners(child.name, pool, { phone: String(rd.parent_whatsapp ?? '') }).filter((m) => m.level !== 'maybe').map((m) => m.learner);
      // Names copied badly from paper still look like the child.
      const near = pool.filter((l) => !ranked.includes(l) && (sharedNames(child.name, l.full_name) >= 2 || rivals.get(`${lead.id}:${i}`) === l.id));
      const looksLike = [...ranked, ...near].slice(0, 4).map((learner) => ({
        id: learner.id, name: learner.full_name ?? '', grade: learner.grade ?? null, classId: learner.class_id ?? null, className: className.get(learner.class_id ?? '') ?? null,
        heldBy: parentName.get(world.heldBy.get(learner.rowId) ?? '') ?? null,
        shouldBe: isBehind(today, learner.grade) ? grade : null,
      }));
      const place = placeLearner(classes, { schoolId, grade: grade ?? '' });
      out.push({
        key: `${lead.id}:${i}`, leadId: lead.id, formId: lead.form_id ?? null, childIndex: i, formTitle: lead.consent_forms?.title ?? '', schoolId, schoolName: schools.get(schoolId) ?? '',
        sentOn: lead.submitted_at ?? '', childName: child.name, grade, age: today.age, typedClass: child.className, gender: child.gender,
        parentName: String(rd.parent_name ?? '').trim(), phone: String(rd.parent_whatsapp ?? '').trim(), email: String(rd.parent_email || lead.email || '').trim(),
        hasAccount: Boolean(lead.matched_parent_id),
        start: startingPoint((Array.isArray(rd.children) ? rd.children[i] : null) as StartAnswers ?? {}, !(Array.isArray(rd.devices) && rd.devices.includes('none'))),
        note: [other ? `The parent wrote another school: ${other}.` : '', String(rd.special_notes ?? '').trim()].filter(Boolean).join(' '), does: looksLike.length ? 'join' : 'add', alone: alone.has(`${lead.id}:${i}`),
        looksLike, classId: place.pick?.id ?? null,
        classes: [...place.fits.map((c) => ({ id: c.id, name: c.name ?? '', fits: true })), ...place.others.map((c) => ({ id: c.id, name: c.name ?? '', fits: false }))],
      });
    });
  }
  return out;
}
