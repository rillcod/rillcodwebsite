import { redirect } from 'next/navigation';

export default function OperationsPerformanceRedirectPage() {
  redirect('/dashboard/accountability?tab=system');
}
