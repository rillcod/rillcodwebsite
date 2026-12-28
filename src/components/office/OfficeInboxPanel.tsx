'use client';

import dynamic from 'next/dynamic';
import { useOfficeOptional } from './OfficeContext';
import { OfficeTabs } from './OfficeTabs';
import { INBOX_SECTIONS } from './types';

const InboxPage = dynamic(() => import('@/app/dashboard/inbox/page'), {
  ssr: false,
  loading: () => <p className="p-6 text-sm text-muted-foreground">Loading inbox...</p>,
});

const WhatsAppGroupsPage = dynamic(() => import('@/app/dashboard/whatsapp-groups/page'), {
  ssr: false,
  loading: () => <p className="p-6 text-sm text-muted-foreground">Loading groups...</p>,
});

type Props = { embedded?: boolean; section?: 'chats' | 'groups' };

export function OfficeInboxPanel({ embedded = false, section = 'chats' }: Props) {
  const office = useOfficeOptional();
  const unassigned = office?.summary?.unassigned ?? 0;

  return (
    <div className={embedded ? 'flex min-h-0 flex-1 flex-col gap-3' : 'space-y-3'}>
      {office ? (
        <OfficeTabs quiet label="WhatsApp" className="shrink-0 lg:hidden" tabs={INBOX_SECTIONS} current={section}
          onSelect={(key) => office.setWorkspace('inbox', key as 'chats' | 'groups')} />
      ) : null}
      {office && unassigned > 0 ? (
        <button type="button" onClick={() => office.setWorkspace('cases')}
          className="min-h-11 shrink-0 touch-manipulation rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 text-left text-sm font-semibold text-amber-950 dark:text-amber-100">
          {unassigned} help {unassigned === 1 ? 'request has nobody on it' : 'requests have nobody on them'}. Choose someone
        </button>
      ) : null}
      <div
        className={
          embedded
            ? '-mx-3 flex h-[calc(100dvh-var(--app-header-height)-var(--app-bottom-nav-height)-9.5rem)] min-h-[26rem] flex-col overflow-hidden border-y border-border sm:mx-0 sm:rounded-2xl sm:border-x lg:h-[78dvh]'
            : '-mx-4 flex min-h-[min(520px,70dvh)] flex-col overflow-hidden rounded-2xl border border-border sm:mx-0 lg:min-h-[min(640px,75dvh)]'
        }
      >
        {section === 'groups' ? <WhatsAppGroupsPage /> : <InboxPage />}
      </div>
    </div>
  );
}
