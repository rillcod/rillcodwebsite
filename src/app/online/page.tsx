import { redirect } from 'next/navigation';

/** Every online class is listed on the registration page, so this short address leads there. */
export default function OnlinePage() {
  redirect('/student-registration');
}
