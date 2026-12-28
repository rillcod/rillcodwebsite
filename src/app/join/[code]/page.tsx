import type { Metadata } from 'next';
import { JoinPage } from '@/components/parents/JoinPage';

export const metadata: Metadata = { title: 'Join the parents’ group', description: 'Tell us your child’s name and your WhatsApp number.', robots: { index: false, follow: false } };

export default async function JoinWithCode({ params }: { params: Promise<{ code: string }> }) {
  return <JoinPage code={(await params).code} />;
}
