import { redirect } from 'next/navigation';

/** Joined with Help and feedback. Links in old messages still arrive. */
export default function ParentFeedbackPage() {
  redirect('/dashboard/feedback');
}
