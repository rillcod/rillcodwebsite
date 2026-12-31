import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (file: string) => readFileSync(file, 'utf8');

describe('lists of actions a phone can always press', () => {
  it('opens above the page, so a card or a scrolling row can never cut it off', () => {
    const menu = read('src/components/ui/MoreMenu.tsx');
    expect(menu).toContain('showModal()');
    for (const page of ['results/page', 'cbt/[id]/page', 'cbt/new/page', 'classes/[id]/page']) expect(read(`src/app/dashboard/${page}.tsx`), page).toContain('<MoreMenu');
  });
  it('never hands the whole results page to the printer', () => {
    const page = read('src/app/dashboard/results/page.tsx');
    expect(page).toContain('<PrintReportCards');
    expect(page).not.toMatch(/startBulkPrint|window\.print\(\)/);
  });
});

describe('a class: each job once, in its own place', () => {
  const page = read('src/app/dashboard/classes/[id]/page.tsx');
  it('keeps every job', () => {
    for (const job of ['Class list', 'Empty mark sheet', 'Logins for the class', 'ID and login cards', 'Check names and classes', 'Learners sign in on this phone', 'Add one with full details', 'Move to another class', 'Fees', 'Add a photo or video', 'Class setup']) expect(page.split(`name="${job}"`).length, job).toBe(2);
  });
  it('writes to parents from the Parents box only, with nothing that needs paid WhatsApp', () => {
    expect(page).not.toContain('Send a message to the class');
    expect(existsSync('src/components/classes/ClassBroadcastModal.tsx')).toBe(false);
    expect(read('src/components/classes/ClassParents.tsx')).toContain('<WriteToGroups');
    expect(read('src/app/api/classes/[id]/broadcast/route.ts')).not.toMatch(/enqueueWhatsApp|template_name/);
  });
});
