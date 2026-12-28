'use client';

import { Suspense } from 'react';
import { HelpAndFeedback } from '@/components/feedback/HelpAndFeedback';
import { OfficeFeedbackPanel } from '@/components/office/OfficeFeedbackPanel';
import { useOfficeAdminRedirect } from '@/components/office/useOfficeAdminRedirect';
import { useAuth } from '@/contexts/auth-context';

const Opening = () => <p className="p-6 text-sm text-muted-foreground">Opening…</p>;

function OfficeQueue() {
  return useOfficeAdminRedirect({ workspace: 'feedback' }) ? <Opening /> : <OfficeFeedbackPanel />;
}

/** Families, learners and schools write here. The office and the teacher on duty answer here. */
export default function FeedbackPage() {
  const { profile, loading, profileLoading } = useAuth();
  if (loading || profileLoading || !profile) return <Opening />;
  if (profile.role === 'admin') return <Suspense fallback={<Opening />}><OfficeQueue /></Suspense>;
  return profile.role === 'teacher' ? <OfficeFeedbackPanel /> : <HelpAndFeedback />;
}
