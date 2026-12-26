import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(path, 'utf8');

describe('People is one place', () => {
  const menu = read('src/components/layout/DashboardNavigation.tsx');
  const pages = ['records', 'students', 'parents', 'teachers', 'students/resend-credentials', 'users'];

  it('has one menu entry, and every part shows the same tabs', () => {
    expect(menu).toContain('name: "People"');
    expect(menu).not.toContain('name: "Resend Credentials"');
    expect(menu).not.toContain('name: "Users"');
    const tabs = read('src/components/people/PeopleTabs.tsx');
    for (const page of pages) {
      expect(tabs).toContain(`'/dashboard/${page}'`);
      expect(read(`src/app/dashboard/${page}/page.tsx`)).toContain('<PeopleTabs />');
    }
  });
  it('opens the other parts already looking for the same person', () => {
    expect(read('src/app/dashboard/records/page.tsx')).toContain('?search=${encodeURIComponent(');
    for (const page of pages.slice(1)) expect(read(`src/app/dashboard/${page}/page.tsx`)).toContain(".get('search')");
  });
});
