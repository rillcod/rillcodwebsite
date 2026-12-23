'use client';

import dynamic from 'next/dynamic';

const NewslettersPage = dynamic(() => import('@/app/dashboard/newsletters/page'), {
  ssr: false,
  loading: () => <p className="p-6 text-sm text-muted-foreground">Loading newsletters...</p>,
});

type Props = { embedded?: boolean };

export function OfficeNewslettersPanel(_props: Props) {
  return <NewslettersPage />;
}
