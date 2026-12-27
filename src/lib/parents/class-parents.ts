import { accessCardCodeForStudent } from '@/lib/access-card-code';
import { normalizeCrmPhone } from '@/lib/crm/contact-book';
import type { FamilyOption } from '@/lib/parents/sibling-links';

export type ParentRow = {
  id: string;
  full_name: string;
  parent_name?: string | null;
  parent_phone?: string | null;
  parent_verified?: boolean;
  family_options?: FamilyOption[];
  has_published_report?: boolean;
};

export type ParentState = 'waiting' | 'missing' | 'confirmed';

/** confirmed: the parent is joined. waiting: we hold a number nobody has confirmed. missing: nothing yet. */
export function parentState(row: ParentRow): ParentState {
  if (row.parent_verified) return 'confirmed';
  return (normalizeCrmPhone(row.parent_phone)?.length ?? 0) >= 11 ? 'waiting' : 'missing';
}

export function splitByParent<T extends ParentRow>(rows: T[]): Record<ParentState, T[]> {
  const out: Record<ParentState, T[]> = { waiting: [], missing: [], confirmed: [] };
  for (const row of [...rows].sort((a, b) => a.full_name.localeCompare(b.full_name))) out[parentState(row)].push(row);
  return out;
}

/** The parents list of a class, opened. Every "send the result" button leads here. */
export function classParentsHref(classId: string): string {
  return `/dashboard/classes/${classId}?operation=roster&parents=1`;
}

/** A WhatsApp message that opens the result page, where the parent confirms the number and adds an email, once. */
export function confirmParentHref(row: ParentRow, className: string, origin: string): string | null {
  const digits = normalizeCrmPhone(row.parent_phone);
  if (!digits || digits.length < 11) return null;
  const link = `${origin}/result-check/${encodeURIComponent(accessCardCodeForStudent(row.id))}`;
  const ready = row.has_published_report;
  const message = row.parent_verified
    ? ready
      ? `Hello from Rillcod Technologies. ${row.full_name}'s result (${className}) is ready. Open it here: ${link}`
      : `Hello from Rillcod Technologies. ${row.full_name}'s results (${className}) are always here: ${link}`
    : `Hello from Rillcod Technologies. ${ready ? `${row.full_name}'s result (${className}) is ready. We were` : `${row.full_name} is in ${className} and we were`} given this number for you. `
      + `Please open this link once to confirm it and add your email: ${link} `
      + 'After that, the same link always opens the results.';
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}
