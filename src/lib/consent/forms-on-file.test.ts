import { expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
import { formsOnFile } from './forms-on-file';

const rows: Record<string, any[]> = {
  form_leads: [{ matched_student_id: 'a' }],
  form_lead_child_links: [{ student_portal_user_id: 'b', status: 'approved' }, { student_portal_user_id: 'c', status: 'candidate' }],
  consent_responses: [{ students: { user_id: 'd' } }],
};
const db = (broken?: string) => ({ from: (table: string) => ({ select: () => ({ in: async () => ({ data: rows[table], error: table === broken ? new Error('no') : null }) }) }) });

it('counts a form filled in online, for a brother or sister, or signed; never a guess', async () => {
  expect(await formsOnFile(db(), ['a', 'b', 'c', 'd', 'e'])).toEqual(['a', 'b', 'd']);
  expect(await formsOnFile(db(), [])).toEqual([]);
  // Not known is not the same as no form.
  await expect(formsOnFile(db('form_lead_child_links'), ['a'])).rejects.toThrow();
});
