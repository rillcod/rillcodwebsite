import { SchoolRegistration } from "@/features/registration";
import { PUBLIC_PAGE_ROOT } from "@/components/mobile/public-styles";
import { PublicPartnershipShowcase } from "@/components/partnerships/PublicPartnershipShowcase";

export default function PartnershipPage() {
  return (
    <div className={`${PUBLIC_PAGE_ROOT} py-10 sm:py-14 px-4`}>
      <div className="container mx-auto max-w-6xl space-y-14">
        <PublicPartnershipShowcase />

        <section id="apply-partnership" className="scroll-mt-24">
          <SchoolRegistration inPage />
        </section>
      </div>
    </div>
  );
}
