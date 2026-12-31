import { redirect } from 'next/navigation';

/** Certificates have one page now. Old links and saved bookmarks still arrive there. */
export default function OldCertificates() {
  redirect('/dashboard/certificates');
}
