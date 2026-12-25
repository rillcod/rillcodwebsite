import Link from "next/link";
import { RELEASE_PATH } from "@/lib/curriculum/href";

/**
 * The academic approval gates live on different pages. One nav strip so teachers
 * and admins are not asked to hunt separate rows in the sidebar.
 */
export function ApprovalGateNav({
  current,
}: {
  current: "weeks" | "plans" | "editions";
}) {
  const item = (href: string, id: "weeks" | "plans" | "editions", label: string) => {
    const active = current === id;
    return (
      <Link
        href={href}
        aria-current={active ? "page" : undefined}
        className={`rounded-xl px-3 py-2 text-xs font-black uppercase tracking-widest ${
          active
            ? "bg-primary text-primary-foreground"
            : "border border-border bg-card text-muted-foreground hover:text-foreground"
        }`}
      >
        {label}
      </Link>
    );
  };

  const hint =
    current === "weeks"
      ? "Release prepared weekly lessons, slides, and homework so students can see them."
      : current === "plans"
        ? "Publish draft class teaching plans so they are active for delivery."
        : "Release the curriculum to schools.";

  return (
    <div className="space-y-1.5">
      <nav aria-label="Approval queues" className="flex flex-wrap gap-2">
        {item("/dashboard/teaching/approvals", "weeks", "Week drafts")}
        {item("/dashboard/lesson-plans/approvals", "plans", "Class plans")}
        {item(RELEASE_PATH, "editions", "Curriculum release")}
      </nav>
      <p className="text-[11px] text-muted-foreground">{hint}</p>
    </div>
  );
}
