'use client';

import { Suspense } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { FeedbackThread } from '@/components/feedback/FeedbackThread';
import { useOfficeAdminRedirect } from '@/components/office/useOfficeAdminRedirect';

function OneMessage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const redirecting = useOfficeAdminRedirect({ workspace: 'feedback', preserveFeedbackId: true, feedbackIdFromPath: id });
  if (redirecting) return <p className="p-6 text-sm text-muted-foreground">Opening…</p>;
  return <div className="mx-auto max-w-2xl p-4"><FeedbackThread id={id} onBack={() => router.push('/dashboard/feedback')} /></div>;
}

export default function FeedbackDetailPage() {
  return <Suspense fallback={<p className="p-6 text-sm text-muted-foreground">Opening…</p>}><OneMessage /></Suspense>;
}
