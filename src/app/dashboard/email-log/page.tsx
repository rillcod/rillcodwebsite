import { redirect } from 'next/navigation';

/** Messages we sent is a part of Accountability now. Old links and saved pages still open it. */
export default function Page() {
  redirect('/dashboard/accountability?tab=messages');
}
