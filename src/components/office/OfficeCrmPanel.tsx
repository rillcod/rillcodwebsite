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
      <div className="-mx-3 flex h-[calc(100dvh-var(--app-header-height)-var(--app-bottom-nav-height)-9.5rem)] min-h-[26rem] flex-col overflow-hidden border-y border-border sm:mx-0 sm:rounded-2xl sm:border-x lg:h-[78dvh]">
        <CrmPage />
      </div>
    </div>
  );
}
