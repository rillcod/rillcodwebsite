import type { Metadata } from 'next';
import { PracticeGame } from '@/components/practice/PracticeGame';

export const metadata: Metadata = {
  title: 'Home practice', description: 'Five quick questions about this week’s lesson. No password needed.',
  robots: { index: false, follow: false },
};

export default async function PracticePage({ params }: { params: Promise<{ token: string }> }) {
  return <PracticeGame token={(await params).token} />;
}
