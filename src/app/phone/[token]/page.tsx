import type { Metadata } from 'next';
import { SaveParentsPage } from '@/components/parents/SaveParentsPage';

export const metadata: Metadata = { title: 'Save parents to this phone', robots: { index: false, follow: false }, referrer: 'no-referrer' };

export default async function PhonePage({ params }: { params: Promise<{ token: string }> }) {
  return <SaveParentsPage token={(await params).token} />;
}
