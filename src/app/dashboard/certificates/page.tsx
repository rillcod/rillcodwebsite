'use client';

import { FamilyCertificates } from '@/components/certificates/FamilyCertificates';
import { StaffCertificates } from '@/components/certificates/StaffCertificates';
import { MOBILE_PAGE_BOTTOM } from '@/components/mobile/mobile-styles';
import { useAuth } from '@/contexts/auth-context';

/** Certificates, one page for everyone. The office gives them; families see, print and save them. */
export default function CertificatesPage() {
  const { profile, loading, profileLoading } = useAuth();
  if (loading || profileLoading || !profile) return <p role="status" className="p-10 text-center text-muted-foreground">Opening certificates…</p>;
  const family = profile.role === 'student' || profile.role === 'parent';
  return <main className={`mx-auto px-4 py-6 sm:px-6 ${family ? 'max-w-3xl' : 'max-w-6xl'} ${MOBILE_PAGE_BOTTOM}`}>{family ? <FamilyCertificates parent={profile.role === 'parent'} /> : <StaffCertificates role={profile.role} />}</main>;
}
