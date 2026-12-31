import { brandContact } from '@/config/brand';

export type NewsletterPurpose = 'service' | 'retention' | 'marketing';

export interface Newsletter {
  id: string;
  title: string;
  content: string;
  status: string | null;
  purpose?: NewsletterPurpose | null;
  created_at: string | null;
  published_at: string | null;
  scheduled_for?: string | null;
  /** Who it was sent to. Only one sent to families opens from a link. */
  scheduled_target?: string | null;
  /** Its address on the public website, and since when. No date means the public cannot open it. */
  web_slug?: string | null;
  web_at?: string | null;
  /** People it was sent to, and how many opened it. Left out when the figures could not be read. */
  _total?: number;
  _viewed?: number;
  _unread?: boolean;
  _can_edit?: boolean;
}

export const PURPOSE_LABELS: Record<NewsletterPurpose, string> = {
  service: 'School update',
  retention: 'Community news',
  marketing: 'Marketing',
};

export type StatusFilter = 'all' | 'draft' | 'scheduled' | 'published';

export const statusOf = (n: Pick<Newsletter, 'status'>): Exclude<StatusFilter, 'all'> =>
  n.status === 'published' ? 'published' : n.status === 'scheduled' ? 'scheduled' : 'draft';

export const STATUS_LABELS: Record<StatusFilter, string> = {
  all: 'All', draft: 'Drafts', scheduled: 'Waiting', published: 'Sent',
};

export const showDate = (value: string | null | undefined, withTime = false) => {
  const date = value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('en-GB', {
    day: 'numeric', month: 'short', year: 'numeric', ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  });
};

/** The message for WhatsApp, with the page anyone in the family can open. */
export const newsLink = (n: Pick<Newsletter, 'id' | 'title' | 'status' | 'scheduled_target'>) => (n.status === 'published' && ['all', 'parents', 'students'].includes(n.scheduled_target ?? '')
  ? `https://wa.me/?text=${encodeURIComponent(`Dear parents, our newsletter is ready: *${n.title}*.\n\nRead it here: ${brandContact.siteUrl}/news/${n.id}`)}` : null);

/** The public page of an article, or null when it is not on the website. */
export const articleLink = (n: Pick<Newsletter, 'web_slug' | 'web_at'>) => (n.web_at && n.web_slug ? `/articles/${n.web_slug}` : null);
/** Opens "Make a post" for this article. */
export const articlePostLink = (id: string) => `/dashboard/showcase?article=${id}`;

const button = 'inline-flex min-h-11 touch-manipulation items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition-colors disabled:opacity-50';
export const PRIMARY = `${button} bg-primary text-primary-foreground hover:bg-primary/90`;
export const PLAIN = `${button} border border-border bg-card text-foreground hover:bg-muted`;
// 16px text on phones: anything smaller makes the page jump in when a box is tapped.
export const FIELD = 'min-h-11 w-full rounded-xl border border-border bg-background px-3 py-2 text-base text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none sm:text-sm';
