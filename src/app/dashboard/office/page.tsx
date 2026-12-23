'use client';

import { Suspense, useEffect } from 'react';
import Link from 'next/link';
import { useAuth } from '@/contexts/auth-context';
import { OfficeProvider, useOffice } from '@/components/office/OfficeContext';
import { OfficeCommandBar } from '@/components/office/OfficeCommandBar';
import { OfficeTabs } from '@/components/office/OfficeTabs';
import { OfficeNavigation } from '@/components/office/OfficeNavigation';
import {
  OFFICE_ZONES,
  SETTINGS_SECTIONS,
  officeZoneForWorkspace,
  type InboxSection,
  type OfficeWorkspace,
  type SettingsSection,
} from '@/components/office/types';
import { OfficeDeskPanel } from '@/components/office/OfficeDeskPanel';
import { CasesPanel } from '@/components/office/CasesPanel';
import { DutyBoardPanel } from '@/components/office/DutyBoardPanel';
import { OfficeInboxPanel } from '@/components/office/OfficeInboxPanel';
import { OfficeFeedbackPanel } from '@/components/office/OfficeFeedbackPanel';
import { OfficeCrmPanel } from '@/components/office/OfficeCrmPanel';
import { OfficeNewslettersPanel } from '@/components/office/OfficeNewslettersPanel';
import { AutomationControlsPanel } from '@/components/office/AutomationControlsPanel';
import { CommunicationTemplatesPanel } from '@/components/office/CommunicationTemplatesPanel';
import { OperationsHealthPanel } from '@/components/office/OperationsHealthPanel';
import { OperationsPerformancePanel } from '@/components/office/OperationsPerformancePanel';

function ZoneIntro() {
  const { workspace } = useOffice();
  const zone = OFFICE_ZONES.find((item) => item.key === officeZoneForWorkspace(workspace));
  if (!zone) return null;
  return <p className="mb-4 hidden text-sm text-muted-foreground lg:block">{zone.intro}</p>;
}

function OfficeWorkspaceBody() {
  const { workspace, section, caseId, setWorkspace } = useOffice();

  if (workspace === 'desk') return <OfficeDeskPanel embedded />;
  if (workspace === 'cases') return <CasesPanel embedded initialCaseId={caseId} />;
  if (workspace === 'duty') return <DutyBoardPanel embedded />;
  if (workspace === 'inbox') {
    const inboxSection = (section as InboxSection) || 'chats';
    return <OfficeInboxPanel embedded section={inboxSection} />;
  }
  if (workspace === 'feedback') return <OfficeFeedbackPanel embedded mode="admin" />;
  if (workspace === 'crm') return <OfficeCrmPanel embedded />;
  if (workspace === 'newsletters') return <OfficeNewslettersPanel embedded />;
  if (workspace === 'settings') {
    const settingsSection = (section as SettingsSection) || 'automation';
    return (
      <div className="min-w-0">
        <OfficeTabs quiet label="Settings" className="mb-4" tabs={SETTINGS_SECTIONS} current={settingsSection}
          onSelect={(key) => setWorkspace('settings', key as SettingsSection)} />
        {settingsSection === 'automation' ? <AutomationControlsPanel embedded /> : null}
        {settingsSection === 'templates' ? <CommunicationTemplatesPanel embedded /> : null}
        {settingsSection === 'health' ? <OperationsHealthPanel embedded /> : null}
        {settingsSection === 'results' ? <OperationsPerformancePanel embedded /> : null}
      </div>
    );
  }
  return null;
}

function OfficeCenterInner() {
  const { profile, loading: authLoading, profileLoading } = useAuth();
  const { workspace, summary, duty, snapshotMeta, setWorkspace } = useOffice();

  useEffect(() => {
    const shortcuts: Record<string, () => void> = {
      '1': () => setWorkspace('desk'),
      '2': () => setWorkspace('cases'),
      '3': () => setWorkspace('inbox', 'chats'),
      '4': () => setWorkspace('duty'),
      '5': () => setWorkspace('feedback'),
      '6': () => setWorkspace('crm'),
      '7': () => setWorkspace('newsletters'),
      '8': () => setWorkspace('settings', 'health'),
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target;
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement || document.querySelector('[role="dialog"]')) {
        return;
      }
      shortcuts[event.key]?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setWorkspace]);

  if (authLoading || profileLoading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center bg-background mobile-page-root">
        <div className="h-10 w-10 animate-spin rounded-full border-4 border-primary border-t-transparent" />
      </div>
    );
  }

  if (!profile || profile.role !== 'admin') {
    return (
      <div className="mx-auto max-w-lg px-4 py-12 mobile-page-root">
        <div className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">
          <p className="font-bold text-foreground">Office Center is for administrators</p>
          <p className="mt-2">
            Use{' '}
            <Link className="font-semibold text-primary underline" href="/dashboard/cases">
              Help Requests
            </Link>{' '}
            or{' '}
            <Link className="font-semibold text-primary underline" href="/dashboard/inbox">
              WhatsApp Inbox
            </Link>{' '}
            for your role.
          </p>
          <Link href="/dashboard" className="mt-4 inline-block min-h-11 font-bold text-primary underline">
            Back to dashboard
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="h-full min-h-0 overflow-y-auto overscroll-y-contain bg-background [-webkit-overflow-scrolling:touch]">
      <div className="mx-auto w-full min-w-0 max-w-7xl px-3 py-4 sm:px-6 sm:py-6 mobile-page-root">
        <header className="mb-3 flex items-center justify-between gap-3 lg:mb-6">
          <div className="min-w-0">
            <h1 className="text-xl font-bold leading-tight text-foreground sm:text-3xl">Office Center</h1>
            <p className="mt-0.5 truncate text-sm text-muted-foreground">
              {duty ? `On duty: ${duty.primaryName || 'Admin review'}` : 'The daily work of the office'}
              {snapshotMeta?.stale ? ' · numbers may be old' : ''}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {[['Accountability', '/dashboard/accountability'], ['Partnerships', '/dashboard/partnerships'], ['Finance', '/dashboard/finance']].map(([label, href]) => (
              <Link key={href} href={href} className="hidden min-h-11 items-center rounded-xl border border-border bg-card px-4 text-sm font-semibold text-foreground hover:bg-muted lg:inline-flex">
                {label}
              </Link>
            ))}
            <button
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent('rillcod:office-command-open'))}
              className="inline-flex min-h-11 touch-manipulation items-center gap-2 rounded-xl border border-border bg-card px-4 text-sm font-semibold text-foreground hover:bg-muted"
            >
              Find
              <kbd className="hidden rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground lg:inline">Ctrl K</kbd>
            </button>
          </div>
        </header>

        <div className="sticky top-0 z-30 -mx-3 mb-4 border-b border-border bg-background/95 px-3 py-2 backdrop-blur sm:-mx-6 sm:px-6 lg:hidden">
          <OfficeTabs label="Office Center" current={workspace} onSelect={(key) => setWorkspace(key as OfficeWorkspace)} tabs={[
            { key: 'desk', label: 'Desk' },
            { key: 'cases', label: 'Help requests', badge: summary?.needsAttention },
            { key: 'inbox', label: 'WhatsApp' },
            { key: 'newsletters', label: 'Newsletters' },
            { key: 'feedback', label: 'Feedback' },
            { key: 'crm', label: 'Follow-up' },
            { key: 'duty', label: 'Duty' },
            { key: 'settings', label: 'Settings', badge: summary?.failedMessages },
          ]} />
        </div>

        <div className="grid gap-6 lg:grid-cols-[240px_minmax(0,1fr)]">
          <aside className="hidden lg:block">
            <OfficeNavigation />
          </aside>

          <div className="min-w-0">
            <ZoneIntro />

            <div className="pb-6">
              <OfficeWorkspaceBody />
            </div>
          </div>
        </div>
      </div>
      <OfficeCommandBar />
    </div>
  );
}

export default function OfficeCenterPage() {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <Suspense
        fallback={
          <div className="flex h-full min-h-[50vh] items-center justify-center mobile-page-root">
            <div className="h-10 w-10 animate-spin rounded-full border-4 border-primary border-t-transparent" />
          </div>
        }
      >
        <OfficeProvider>
          <OfficeCenterInner />
        </OfficeProvider>
      </Suspense>
    </div>
  );
}
