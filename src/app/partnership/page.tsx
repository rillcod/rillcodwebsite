import { SchoolRegistration } from "@/features/registration";
import { PUBLIC_PAGE_ROOT } from "@/components/mobile/public-styles";
import { PublicPartnershipShowcase } from "@/components/partnerships/PublicPartnershipShowcase";

export default function PartnershipPage() {
  return (
    <div className={`${PUBLIC_PAGE_ROOT} py-10 sm:py-14 px-4`}>
      <div className="container mx-auto max-w-6xl space-y-14">
        <PublicPartnershipShowcase />

        <section id="apply-partnership" className="scroll-mt-24 max-w-2xl mx-auto space-y-4">
          <div className="text-center space-y-1">
            <p className="text-[11px] font-black uppercase tracking-widest text-emerald-600 dark:text-emerald-400">
              Start Your Partnership
            </p>
            <h2 className="text-2xl sm:text-3xl font-black text-foreground">
              Register Your School in 2 Minutes
            </h2>
            <p className="text-xs sm:text-sm text-muted-foreground">
              Fill in your school&apos;s details below — our partnership team will prepare your tailored proposal and reach out right away.
            </p>
          </div>
          <SchoolRegistration />
        </section>
      </div>
    </div>
  );
}
