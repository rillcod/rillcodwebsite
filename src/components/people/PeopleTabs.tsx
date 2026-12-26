'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useAuth } from '@/contexts/auth-context';

const TABS = [
  { name: 'Everyone', href: '/dashboard/records', does: 'Find a person, see their family and school, and print lists and cards.' },
  { name: 'Logins', href: '/dashboard/students/resend-credentials', does: 'Send a login by email or WhatsApp, print login slips, and switch on new learners.' },
  { name: 'Accounts', href: '/dashboard/users', does: 'Create an account, edit it, set a new password, remove it, and fix account problems.' },
];

/** The three parts of People, for an admin. Everyone else has one part, so they see no tabs. */
export function PeopleTabs() {
  const { profile } = useAuth();
  const path = usePathname();
  const here = TABS.find((tab) => tab.href === path);
  if (profile?.role !== 'admin') return null;
  return (
    <div className="space-y-2">
      <nav aria-label="People" className="flex gap-1 overflow-x-auto border-b border-border">
        {TABS.map((tab) => (
          <Link key={tab.href} href={tab.href} aria-current={tab === here ? 'page' : undefined}
            className={`flex min-h-11 items-center whitespace-nowrap border-b-2 px-4 text-[15px] font-semibold ${tab === here ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>{tab.name}</Link>
        ))}
      </nav>
      {here && <p className="text-sm text-muted-foreground">{here.does}</p>}
    </div>
  );
}
