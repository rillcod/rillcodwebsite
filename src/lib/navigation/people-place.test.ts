import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(path, 'utf8');

describe('People is one place', () => {
  const menu = read('src/components/layout/DashboardNavigation.tsx');
  const pages = ['records', 'students', 'parents', 'teachers'];
  const page = read('src/app/dashboard/records/page.tsx');
  const panel = read('src/components/people/PersonPanel.tsx');

  it('has one menu entry, and its four parts show the same tabs', () => {
    expect(menu).toContain('name: "People"');
    expect(menu).not.toContain('name: "Resend Credentials"');
    expect(menu).not.toContain('name: "Users"');
    const tabs = read('src/components/people/PeopleTabs.tsx');
    expect(tabs.match(/href: '/g)).toHaveLength(4);
    for (const part of pages) {
      expect(tabs).toContain(`'/dashboard/${part}'`);
      expect(read(`src/app/dashboard/${part}/page.tsx`)).toContain('<PeopleTabs />');
    }
  });
  it('opens the other parts already looking for the same person', () => {
    expect(panel).toContain('?search=${encodeURIComponent(');
    for (const part of pages) expect(read(`src/app/dashboard/${part}/page.tsx`)).toContain(".get('search')");
  });
  it('has one page for records, logins and accounts, and old links still arrive', () => {
    for (const gone of ['users', 'students/resend-credentials']) expect(existsSync(`src/app/dashboard/${gone}/page.tsx`)).toBe(false);
    expect(read('next.config.ts')).toContain("source: '/dashboard/:old(users|students/resend-credentials)'");
    expect(page).toContain("not_activated: 'none'");
  });
  it('kept every job of the three pages', () => {
    for (const job of ['Show password', 'Send login', 'New password and send', 'Make login and send', 'Choose a password', 'Copy login', 'Print card', 'Send receipt', 'Send balance', 'Copy parent link', 'Write report', 'Edit account', 'Remove', 'Children and access']) expect(panel).toContain(job);
    for (const job of ['Show passwords', 'Print login cards', 'Print passwords', 'Save passwords as PDF', 'Make logins for all', 'Add an account', 'Print a list', 'Registration list', 'Kind of enrolment']) expect(page).toContain(job);
    const right = read('src/components/people/PutRight.tsx');
    for (const job of ['Finish half-done registrations', 'Join old parent accounts', 'Join double learners', 'Repair accounts and logins', 'Clear unused learner records']) expect(right).toContain(job);
  });
  it('keeps changing accounts for the office only', () => {
    expect(page).toContain("const admin = roleHasCapability(profile?.role, 'manage_users')");
    expect(page).toContain('{admin && <PutRight');
    for (const job of ['does.edit', 'does.remove', 'does.choosePassword']) expect(panel).toMatch(new RegExp(`admin && live[^\\n]*${job.replace('.', '\\.')}`));
  });
});
