import { StudentRegistration } from "@/features/registration";
import { PUBLIC_PAGE_ROOT } from "@/components/mobile/public-styles";

export default function StudentRegistrationPage() {
  return (
    <div className={`${PUBLIC_PAGE_ROOT} relative transition-colors duration-300`}>
      {/* Atmosphere — brand dark plane + soft primary wash */}
      <div
        className="pointer-events-none absolute inset-0"
        aria-hidden
        style={{
          background:
            'radial-gradient(ellipse 80% 50% at 50% -10%, color-mix(in oklab, var(--primary) 18%, transparent), transparent 55%), radial-gradient(ellipse 60% 40% at 100% 80%, color-mix(in oklab, #ef4444 8%, transparent), transparent 50%), radial-gradient(ellipse 50% 35% at 0% 60%, color-mix(in oklab, var(--primary) 10%, transparent), transparent 45%)',
        }}
      />

      <div className="relative z-10 container mx-auto flex min-h-dvh max-w-6xl items-start justify-center pl-[max(1rem,var(--safe-area-left))] pr-[max(1rem,var(--safe-area-right))] pt-[max(0.5rem,var(--safe-area-top))] pb-[max(4rem,var(--safe-area-bottom))] sm:py-8">
        <StudentRegistration />
      </div>
    </div>
  );
}
