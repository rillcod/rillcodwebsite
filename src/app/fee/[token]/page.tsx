import type { Metadata } from 'next';
import { FamilyFeePage } from '@/components/finance/who-paid/FamilyFeePage';

export const metadata: Metadata = { title: 'Class fee', description: 'Pay online or send your receipt. No password needed.', robots: { index: false, follow: false } };

export default async function FeePage({ params }: { params: Promise<{ token: string }> }) {
  return <FamilyFeePage token={(await params).token} />;
}
