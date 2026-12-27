"use client";

import Link from "next/link";
import { useAuth } from "@/contexts/auth-context";
import { ArrowLeftIcon, ArrowRightIcon } from "@/lib/icons";

/**
 * Guide actions follow the role. Teachers teach from classes. Admins write
 * and roll out the official curriculum. One page, two doors — never show
 * Rollout to a teacher.
 */
export function AcademicGuideHeaderBack() {
  const { profile } = useAuth();
  const isAdmin = profile?.role === "admin";
  return (
    <Link
      href={isAdmin ? "/dashboard/academic" : "/dashboard/classes"}
      className="inline-flex items-center gap-2 text-sm font-bold text-primary"
    >
      <ArrowLeftIcon className="h-4 w-4" />
      {isAdmin ? "Back to Academic Office" : "Back to My Classes"}
    </Link>
  );
}

export function AcademicGuideCtas() {
  const { profile } = useAuth();
  const isAdmin = profile?.role === "admin";

  return (
    <div className="mt-6 flex flex-wrap gap-3">
      <Link
        href="/dashboard/classes"
        className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-black text-primary-foreground"
      >
        Open My Classes <ArrowRightIcon className="h-4 w-4" />
      </Link>
      {isAdmin ? (
        <>
          <Link
            href="/dashboard/academic/build"
            className="inline-flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-bold text-foreground"
          >
            Write and release the curriculum
          </Link>
        </>
      ) : (
        <Link
          href="/dashboard/learner-progress?view=delivery"
          className="inline-flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-bold text-foreground"
        >
          Class progress
        </Link>
      )}
    </div>
  );
}
