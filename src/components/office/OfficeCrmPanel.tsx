'use client';

import dynamic from 'next/dynamic';

const ContactsPage = dynamic(() => import('@/app/dashboard/crm/page'), {
  ssr: false,
  loading: () => <p className="p-6 text-sm text-muted-foreground">Opening Contacts…</p>,
});

export function OfficeCrmPanel(_props: { embedded?: boolean }) {
  return <ContactsPage />;
}
