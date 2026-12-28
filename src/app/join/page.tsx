import type { Metadata } from 'next';
import { JoinPage } from '@/components/parents/JoinPage';

export const metadata: Metadata = { title: 'Join the parents’ group', description: 'Type the code from the teacher.', robots: { index: false, follow: false } };

export default function JoinWithoutCode() {
  return <JoinPage code="" />;
}
