"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/contexts/auth-context";
import {
  ClipboardDocumentListIcon,
  AcademicCapIcon,
  BanknotesIcon,
  BoltIcon,
  Cog6ToothIcon,
  CpuChipIcon,
  DocumentTextIcon,
  ShieldCheckIcon,
} from "@/lib/icons";

const SettingsPanel = dynamic<{ embedded?: boolean; forcedTab?: string }>(
  () => import("../settings/panel"),
  { ssr: false }
);
const SystemActivity = dynamic<{ embedded?: boolean }>(
  () => import("../activity-logs/panel"),
  { ssr: false }
);
const SystemHealth = dynamic<{ embedded?: boolean }>(
  () => import("../progression/marker-integrity/panel"),
  { ssr: false }
);

type ViewId = "lms" | "ai" | "activity" | "health";

const VIEWS = [
  {
    id: "lms" as const,
    label: "How the app behaves",
    purpose: "Colour, lessons and logins",
    icon: Cog6ToothIcon,
  },
  {
    id: "ai" as const,
    label: "AI keys",
    purpose: "Whether they are in place",
    icon: CpuChipIcon,
  },
  {
    id: "activity" as const,
    label: "Who did what",
    purpose: "A record of changes",
    icon: ClipboardDocumentListIcon,
  },
  {
    id: "health" as const,
    label: "Records check",
    purpose: "Find and mend wrong records",
    icon: ShieldCheckIcon,
  },
];

const CONFIGURATION_VIEWS = VIEWS.filter((item) =>
  ["lms", "ai"].includes(item.id)
);
const MONITORING_VIEWS = VIEWS.filter((item) =>
  ["activity", "health"].includes(item.id)
);

function PlatformOperationsContent() {
  const { profile, loading } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const requested = searchParams.get("view") as ViewId | null;
  const view = VIEWS.some((item) => item.id === requested) ? requested! : "lms";

  if (loading)
    return (
      <div className="p-8 text-sm text-muted-foreground">
        Opening…
      </div>
    );
  if (profile?.role !== "admin") return null;

  return (
    <main className="min-h-screen bg-background text-foreground mobile-page-root">
      <div className="mx-auto max-w-[96rem] space-y-5 px-3 py-5 sm:px-6">
        <header className="rounded-2xl border border-border bg-card p-5 sm:p-6">
          <h1 className="text-xl font-bold sm:text-2xl">App settings</h1>
        </header>

        <nav
          className="grid gap-2 rounded-2xl border border-border bg-card p-3 sm:grid-cols-2"
          aria-label="Platform configuration"
        >
          {CONFIGURATION_VIEWS.map((item) => {
            const Icon = item.icon;
            const active = view === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() =>
                  router.replace(
                    `/dashboard/platform-operations?view=${item.id}`,
                    {
                      scroll: false,
                    }
                  )
                }
                aria-pressed={active}
                className={`flex items-start gap-3 rounded-xl border p-3 text-left transition-colors ${
                  active
                    ? "border-primary/40 bg-primary/10"
                    : "border-border bg-background/40 hover:border-primary/30 hover:bg-muted/40"
                }`}
              >
                <Icon
                  className={`mt-0.5 h-4 w-4 shrink-0 ${
                    active ? "text-primary" : "text-muted-foreground"
                  }`}
                />
                <span>
                  <span className="block text-xs font-bold">{item.label}</span>
                  <span className="mt-1 block text-xs leading-snug text-muted-foreground">
                    {item.purpose}
                  </span>
                </span>
              </button>
            );
          })}
        </nav>

        <details
          className="rounded-2xl border border-border bg-card"
          open={MONITORING_VIEWS.some((item) => item.id === view) || undefined}
        >
          <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-bold [&::-webkit-details-marker]:hidden">
            <span>More settings</span>
          </summary>
          <div className="grid gap-2 border-t border-border p-3 sm:grid-cols-2 lg:grid-cols-5">
            {MONITORING_VIEWS.map((item) => {
              const Icon = item.icon;
              const active = view === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() =>
                    router.replace(
                      `/dashboard/platform-operations?view=${item.id}`,
                      { scroll: false }
                    )
                  }
                  aria-pressed={active}
                  className={`flex items-start gap-3 rounded-xl border p-3 text-left transition-colors ${
                    active
                      ? "border-primary/40 bg-primary/10"
                      : "border-border bg-background/40 hover:border-primary/30 hover:bg-muted/40"
                  }`}
                >
                  <Icon className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                  <span>
                    <span className="block text-xs font-bold">{item.label}</span>
                    <span className="mt-1 block text-xs text-muted-foreground">
                      {item.purpose}
                    </span>
                  </span>
                </button>
              );
            })}
            {[
              {
                href: "/dashboard/learner-progress?view=rules",
                label: "Teaching rules",
                purpose: "Terms and moving up",
                icon: AcademicCapIcon,
              },
              {
                href: "/dashboard/office?workspace=settings&section=automation",
                label: "Automatic messages",
                purpose: "What goes out, and when",
                icon: BoltIcon,
              },
              {
                href: "/dashboard/office?workspace=settings&section=templates",
                label: "Wording of messages",
                purpose: "Change the words",
                icon: DocumentTextIcon,
              },
              {
                href: "/dashboard/finance?workspace=settings",
                label: "Finance settings",
                purpose: "Bank accounts, prices and reminders",
                icon: BanknotesIcon,
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className="flex items-start gap-3 rounded-xl border border-border bg-background/40 p-3 text-left transition-colors hover:border-primary/30 hover:bg-muted/40"
                >
                  <Icon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                  <span>
                    <span className="block text-xs font-bold">{item.label}</span>
                    <span className="mt-1 block text-xs text-muted-foreground">
                      {item.purpose}
                    </span>
                  </span>
                </Link>
              );
            })}
          </div>
        </details>

        <section className="min-w-0 overflow-hidden rounded-2xl border border-border bg-background">
          {view === "lms" && <SettingsPanel embedded forcedTab="lms-config" />}
          {view === "ai" && <SettingsPanel embedded forcedTab="ai-config" />}
          {view === "activity" && <SystemActivity embedded />}
          {view === "health" && <SystemHealth embedded />}
        </section>
      </div>
    </main>
  );
}

export default function PlatformOperationsPage() {
  return (
    <Suspense
      fallback={
        <div className="p-8 text-sm text-muted-foreground">
          Opening…
        </div>
      }
    >
      <PlatformOperationsContent />
    </Suspense>
  );
}
