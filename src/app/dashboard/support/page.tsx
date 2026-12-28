import { redirect } from 'next/navigation';

/** Asking for help and giving feedback are one page now. Old links still arrive. */
export default function SupportPage() {
  redirect('/dashboard/feedback');
}
