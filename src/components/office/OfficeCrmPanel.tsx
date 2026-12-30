'use client';

import dynamic from 'next/dynamic';

const CrmPage = dynamic(() => import('@/app/dashboard/crm/page'), {
  ssr: false,
  loading: () => <p className="p-6 text-sm text-muted-foreground">Opening Contacts…</p>,
});

type Props = { embedded?: boolean };

export function OfficeCrmPanel(_props: Props) {
  return (
    <div className="space-y-3">
      <div className="-mx-3 flex min-h-[76dvh] flex-col overflow-hidden border-y border-border sm:mx-0 sm:rounded-2xl sm:border-x lg:h-[82dvh]">
        <CrmPage />
      </div>
    </div>
  );
}
