export type OfficeWorkspace =
  | 'desk'
  | 'cases'
  | 'duty'
  | 'inbox'
  | 'feedback'
  | 'crm'
  | 'newsletters'
  | 'settings';

export type InboxSection = 'chats' | 'groups';
export type SettingsSection = 'automation' | 'templates';

export type OfficeSection = InboxSection | SettingsSection | null;

export type OfficeChangeDomain =
  | 'cases'
  | 'duty'
  | 'feedback'
  | 'inbox'
  | 'crm'
  | 'newsletters'
  | 'settings'
  | 'health'
  | 'desk';

export type DeskSummary = {
  needsAttention: number;
  unassigned: number;
  failedMessages: number;
  successfulMessages: number;
  automationProblems: number;
  automationHealthy: number;
};

export type DutySnapshot = {
  primaryName: string | null;
  primaryId: string | null;
  available: number;
  totalEligible: number;
};

export type OfficeSnapshotMeta = {
  loading: boolean;
  refreshing: boolean;
  lastUpdatedAt: string | null;
  stale: boolean;
  error: string | null;
};

export const OFFICE_WORKSPACES: Array<{ key: OfficeWorkspace; label: string; short: string }> = [
  { key: 'desk', label: 'Desk', short: 'Desk' },
  { key: 'cases', label: 'Help requests', short: 'Help' },
  { key: 'duty', label: 'Who is on duty', short: 'Duty' },
  { key: 'inbox', label: 'WhatsApp', short: 'Inbox' },
  { key: 'feedback', label: 'Feedback and questions', short: 'Feedback' },
  { key: 'crm', label: 'Contacts', short: 'Contacts' },
  { key: 'newsletters', label: 'Newsletters', short: 'Mail' },
  { key: 'settings', label: 'Settings', short: 'Setup' },
];

export const INBOX_SECTIONS: Array<{ key: InboxSection; label: string; hint: string }> = [
  { key: 'chats', label: 'Chats', hint: 'One person at a time' },
  { key: 'groups', label: 'Parents and groups', hint: 'Who to write to, and class and school WhatsApp groups' },
];

export const SETTINGS_SECTIONS: Array<{ key: SettingsSection; label: string; hint: string }> = [
  { key: 'automation', label: 'Automatic messages', hint: 'What goes out by itself, and when' },
  { key: 'templates', label: 'Wording', hint: 'The words of the messages' },
];

export const OFFICE_WORKSPACE_KEYS = new Set<string>(OFFICE_WORKSPACES.map((w) => w.key));

export function parseOfficeWorkspace(value: string | null | undefined): OfficeWorkspace {
  if (value && OFFICE_WORKSPACE_KEYS.has(value)) return value as OfficeWorkspace;
  return 'desk';
}

export function parseInboxSection(value: string | null | undefined): InboxSection {
  return value === 'groups' ? 'groups' : 'chats';
}

export function parseSettingsSection(value: string | null | undefined): SettingsSection {
  return value === 'templates' ? value : 'automation';
}

/** Watching moved to Monitoring; Settings holds only what can be set. Old links and saved notices still arrive. */
export const MONITORING_SYSTEM = '/dashboard/accountability?tab=system';
export const movedToMonitoring = (workspace: string | null | undefined, section: string | null | undefined) => workspace === 'settings' && (section === 'health' || section === 'results');

/** Map legacy / external dashboard URLs into Office Center workspace targets. */
export function resolveOfficeTarget(href: string | null | undefined): {
  workspace: OfficeWorkspace;
  section?: InboxSection | SettingsSection;
  caseId?: string;
  feedbackId?: string;
  conversationId?: string;
} | null {
  if (!href) return null;
  try {
    const url = href.startsWith('http') ? new URL(href) : new URL(href, 'https://local.invalid');
    const path = url.pathname;
    const id = url.searchParams.get('id');
    const conversationId = url.searchParams.get('conversation') || undefined;

    if (path.startsWith('/dashboard/office')) {
      if (movedToMonitoring(url.searchParams.get('workspace'), url.searchParams.get('section'))) return null;
      return {
        workspace: parseOfficeWorkspace(url.searchParams.get('workspace')),
        section:
          url.searchParams.get('workspace') === 'inbox'
            ? parseInboxSection(url.searchParams.get('section'))
            : url.searchParams.get('workspace') === 'settings'
              ? parseSettingsSection(url.searchParams.get('section'))
              : undefined,
        caseId: url.searchParams.get('id') || undefined,
        feedbackId: url.searchParams.get('feedbackId') || undefined,
        conversationId,
      };
    }
    if (path.startsWith('/dashboard/cases')) {
      return { workspace: 'cases', caseId: id || undefined };
    }
    if (path.startsWith('/dashboard/feedback/')) {
      return { workspace: 'feedback', feedbackId: path.split('/').pop() || undefined };
    }
    if (path === '/dashboard/feedback') return { workspace: 'feedback' };
    if (path === '/dashboard/inbox') {
      return { workspace: 'inbox', section: 'chats', conversationId };
    }
    if (path === '/dashboard/whatsapp-groups') return { workspace: 'inbox', section: 'groups' };
    if (path === '/dashboard/crm') return { workspace: 'crm' };
    if (path === '/dashboard/newsletters') return { workspace: 'newsletters' };
    if (path.includes('operations-duty') || path.includes('office-desk')) {
      return { workspace: path.includes('duty') ? 'duty' : 'desk' };
    }
    if (path.includes('communication-templates')) return { workspace: 'settings', section: 'templates' };
    if (path.includes('automation-controls')) return { workspace: 'settings', section: 'automation' };
  } catch {
    return null;
  }
  return null;
}
