import { redirect } from 'next/navigation';

export default function OperationsHealthRedirectPage() {
  redirect('/dashboard/accountability?tab=system');
}
