import { redirect } from 'next/navigation';

/** Marking lives on one page. Old links and bookmarks still arrive here. */
export default async function OldGradingPage({ searchParams }: { searchParams: Promise<{ class_id?: string }> }) {
  const { class_id } = await searchParams;
  redirect(class_id ? `/dashboard/grades?class_id=${encodeURIComponent(class_id)}` : '/dashboard/grades');
}
