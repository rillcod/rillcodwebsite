// @refresh reset
"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import Link from "next/link";
import { useAuth } from "@/contexts/auth-context";
import {
  ClipboardDocumentListIcon,
  MagnifyingGlassIcon,
  ArrowPathIcon,
  DocumentTextIcon,
  ShieldCheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ArrowDownTrayIcon,
  PrinterIcon,
  BellIcon,
  XMarkIcon,
  EyeIcon,
  QrCodeIcon,
  KeyIcon,
  LinkIcon,
  UserIcon,
  UserGroupIcon,
  ClipboardIcon,
} from "@/lib/icons";
import { toast } from "sonner";
import { AUDIT_CATEGORIES, askFor, categoryForAction } from "@/lib/audit/categories";
import { foldLines, sayLine } from "@/lib/audit/fold";
import { motion, AnimatePresence } from "framer-motion";
import {
  formatAuditDetail,
  formatAuditFacts,
  formatAuditItem,
  formatAuditWho,
  getAuditAccessMethod,
  getAuditViewerRole,
  humanizeAuditAction,
  humanizeAuditActionBase,
  isResultCheckAction,
  summarizeUserAgent,
} from "@/lib/audit/humanize";
import { brandContact } from "@/config/brand";

interface AuditLog {
  id: string;
  user_id: string | null;
  action: string;
  resource_type: string | null;
  resource_id: string | null;
  table_name: string | null;
  record_id: string | null;
  old_value: string | null;
  new_value: string | null;
  old_values: Record<string, any> | null;
  new_values: Record<string, any> | null;
  ip_address: string | null;
  user_agent?: string | null;
  created_at: string;
  portal_users?: { full_name: string; email: string; role: string } | null;
  about_school?: string | null;
  about?: { learner?: string; school?: string; klass?: string; people?: string[] } | null;
  /** The other lines saved by the same press. */
  more?: AuditLog[];
}

function CategoryChip({ action }: { action: string }) {
  const cat = categoryForAction(action);
  if (!cat) return null;
  const tone = cat.accountable
    ? "bg-primary/10 text-primary border-primary/25"
    : cat.id === "finance"
    ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25"
    : cat.id === "students"
    ? "bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/25"
    : "bg-muted text-muted-foreground border-border";
  return (
    <span className={`inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-bold border ${tone}`}>
      {cat.label}
    </span>
  );
}

function AccessMethodChip({
  method,
  label,
}: {
  method: string | null;
  label: string | null;
}) {
  if (!method || method === "unknown" || !label) return null;
  const styles =
    method === "qr"
      ? "bg-sky-500/10 text-sky-800 dark:text-sky-300 border-sky-500/25"
      : method === "typed"
      ? "bg-amber-500/10 text-amber-800 dark:text-amber-300 border-amber-500/25"
      : "bg-violet-500/10 text-violet-800 dark:text-violet-300 border-violet-500/25";
  const Icon =
    method === "qr" ? QrCodeIcon : method === "typed" ? KeyIcon : LinkIcon;
  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border ${styles}`}
    >
      <Icon className="w-3 h-3 shrink-0" />
      {label}
    </span>
  );
}

function ViewerRoleChip({
  role,
}: {
  role: ReturnType<typeof getAuditViewerRole>;
}) {
  const map: Record<
    string,
    { label: string; className: string; Icon: typeof UserIcon }
  > = {
    admin: {
      label: "Admin",
      className:
        "bg-rose-500/10 text-rose-800 dark:text-rose-300 border-rose-500/25",
      Icon: ShieldCheckIcon,
    },
    teacher: {
      label: "Teacher",
      className:
        "bg-indigo-500/10 text-indigo-800 dark:text-indigo-300 border-indigo-500/25",
      Icon: UserIcon,
    },
    school: {
      label: "School",
      className:
        "bg-indigo-500/10 text-indigo-800 dark:text-indigo-300 border-indigo-500/25",
      Icon: UserGroupIcon,
    },
    parent: {
      label: "Parent",
      className:
        "bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 border-emerald-500/25",
      Icon: UserIcon,
    },
    visitor: {
      label: "Visitor",
      className: "bg-muted text-muted-foreground border-border",
      Icon: UserIcon,
    },
    staff: {
      label: "Staff",
      className: "bg-primary/10 text-primary border-primary/20",
      Icon: UserIcon,
    },
    system: {
      label: "No name",
      className: "bg-muted text-muted-foreground border-border",
      Icon: ShieldCheckIcon,
    },
  };
  const cfg = map[role] || map.system;
  const Icon = cfg.Icon;
  return (
    <span
      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold border ${cfg.className}`}
    >
      <Icon className="w-3 h-3" />
      {cfg.label}
    </span>
  );
}

/** Ways to look closer at result checks. They show only while that group is open. */
const CHECK_FILTERS: Array<{ id: string; label: string; eventType: string; accessMethod: string }> = [
  { id: "checks", label: "Every check", eventType: "result_check_*", accessMethod: "" },
  { id: "opened", label: "Report opened", eventType: "result_check_verified", accessMethod: "" },
  { id: "qr", label: "QR scans", eventType: "result_check_*", accessMethod: "qr" },
  { id: "typed", label: "Typed numbers", eventType: "result_check_*", accessMethod: "typed" },
  { id: "blocked", label: "Blocked", eventType: "result_check_blocked", accessMethod: "" },
  { id: "pending", label: "Not published", eventType: "result_check_pending", accessMethod: "" },
];

const lagosDay = (daysAgo = 0) => new Date(Date.now() - daysAgo * 86_400_000).toLocaleDateString("en-CA", { timeZone: "Africa/Lagos" });

function resolveAuditResourceLink(log: AuditLog): { href: string; label: string } | null {
  const resType = (log.resource_type || log.table_name || "").toLowerCase();
  const resId = log.resource_id || log.record_id || "";
  if (resType.includes("cbt_exam") && resId) {
    return { href: `/dashboard/cbt/${resId}`, label: "Open CBT Exam →" };
  }
  if ((resType.includes("student") || resType.includes("progress_report")) && resId) {
    return { href: `/dashboard/students/${resId}/report`, label: "Open Student Report →" };
  }
  if ((resType === "class" || resType === "classes") && resId) {
    return { href: `/dashboard/classes/${resId}`, label: "Open Class →" };
  }
  if (resType === "school_billing_doc") {
    return { href: `/dashboard/finance?tab=billing${resId ? `&schoolId=${encodeURIComponent(resId)}` : ""}`, label: "Open School Billing Docs →" };
  }
  if (resType === "school" || resType === "schools") {
    return { href: "/dashboard/schools", label: "Open Schools →" };
  }
  if (resType === "academic_settings") {
    return { href: "/dashboard/settings", label: "Open Academic Settings →" };
  }
  if (resType.includes("invoice") || resType.includes("payment") || resType.includes("billing")) {
    return { href: "/dashboard/finance?workspace=invoices", label: "Open Finance Invoices →" };
  }
  if (resType.includes("teacher") || (log.action || "").includes("teacher")) {
    return { href: "/dashboard/teachers", label: "Open Teachers →" };
  }
  if (resType.includes("consent")) {
    return { href: "/dashboard/consent-forms", label: "Open Consent Forms →" };
  }
  if (resType.includes("portal_user") || resType.includes("user")) {
    return { href: "/dashboard/records", label: "Open Accounts →" };
  }
  return null;
}

function extractChangedFields(
  oldVals: Record<string, any> | null,
  newVals: Record<string, any> | null,
): Array<{ field: string; before: string; after: string }> {
  if (!oldVals || !newVals) return [];
  const keys = Array.from(new Set([...Object.keys(oldVals), ...Object.keys(newVals)]));
  const ignored = new Set(["updated_at", "created_at", "id", "exam_id", "school_id"]);
  const diffs: Array<{ field: string; before: string; after: string }> = [];
  for (const k of keys) {
    if (ignored.has(k)) continue;
    const a = oldVals[k];
    const b = newVals[k];
    const sa = a === null || a === undefined ? "—" : typeof a === "object" ? JSON.stringify(a) : String(a);
    const sb = b === null || b === undefined ? "—" : typeof b === "object" ? JSON.stringify(b) : String(b);
    if (sa !== sb) {
      diffs.push({
        field: k.replace(/_/g, " "),
        before: sa.slice(0, 120),
        after: sb.slice(0, 120),
      });
    }
    if (diffs.length >= 10) break;
  }
  return diffs;
}

function AuditInspectorModal({
  log,
  onClose,
}: {
  log: AuditLog;
  onClose: () => void;
}) {
  const user = log.portal_users;
  const who = formatAuditWho(log);
  const access = getAuditAccessMethod(log);
  const role = getAuditViewerRole(log);
  const facts = formatAuditFacts(log);
  const isResult = isResultCheckAction(log.action);
  const resourceLink = resolveAuditResourceLink(log);
  const changedFields = !isResult ? extractChangedFields(log.old_values, log.new_values) : [];
  const deviceLabel = summarizeUserAgent(log.user_agent);

  const handleCopySummary = async () => {
    const lines = [
      `Audit ID: ${log.id}`,
      `Time: ${new Date(log.created_at).toLocaleString()}`,
      ...facts.map((f) => `${f.label}: ${f.value}`),
      ...(log.ip_address ? [`IP: ${log.ip_address}`] : []),
    ];
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      toast.success("Audit record summary copied");
    } catch {
      toast.error("Could not copy to clipboard");
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-[110] bg-black/80 backdrop-blur-xl flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <motion.div
        initial={{ scale: 0.98, opacity: 0, y: 24 }}
        animate={{ scale: 1, opacity: 1, y: 0 }}
        exit={{ scale: 0.98, opacity: 0, y: 24 }}
        className="bg-card border border-border rounded-t-3xl sm:rounded-3xl w-full max-w-2xl overflow-hidden shadow-2xl p-4 sm:p-6 space-y-4 sm:space-y-5 flex flex-col max-h-[92dvh] sm:max-h-[85dvh] mobile-page-root"
      >
        <div className="flex items-start justify-between border-b border-border pb-4 shrink-0 gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary shrink-0">
              <ShieldCheckIcon className="w-5 h-5" />
            </div>
            <div className="min-w-0 space-y-1.5">
              <h3 className="text-base sm:text-lg font-black text-foreground leading-snug">
                {humanizeAuditActionBase(log.action, log)}
              </h3>
              <div className="flex flex-wrap items-center gap-1.5">
                <CategoryChip action={log.action} />
                <ViewerRoleChip role={role} />
                {access && (
                  <AccessMethodChip
                    method={access.method}
                    label={access.shortLabel || access.label}
                  />
                )}
              </div>
              <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest">
                {new Date(log.created_at).toLocaleString()}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full hover:bg-muted flex items-center justify-center text-muted-foreground shrink-0"
          >
            <XMarkIcon className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-5 overflow-y-auto custom-scrollbar flex-1 pr-1">
          <div className="bg-muted/40 border border-border rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <span className="text-[10px] font-black uppercase tracking-widest text-muted-foreground block mb-1">
                Who
              </span>
              <p className="font-bold text-foreground">
                {who?.title || "No name was saved"}
              </p>
              {who?.subtitle && (
                <p className="text-muted-foreground mt-0.5">{who.subtitle}</p>
              )}
            </div>
            <div>
              <span className="text-[10px] font-black uppercase tracking-widest text-muted-foreground block mb-1">
                Account / IP
              </span>
              <p className="font-medium text-foreground">
                {user?.email || (isResult ? "Public / no staff login" : "—")}
              </p>
              {log.ip_address && (
                <p className="text-muted-foreground font-mono text-[11px] mt-0.5">
                  IP: {log.ip_address}
                </p>
              )}
              {deviceLabel && (
                <p className="text-muted-foreground text-[11px] mt-0.5">
                  Device: {deviceLabel}
                </p>
              )}
            </div>
          </div>

          <div className="space-y-2">
            <h4 className="text-xs font-black uppercase tracking-widest text-foreground">
              What this record means
            </h4>
            <dl className="bg-background border border-border rounded-2xl divide-y divide-border/70">
              {facts.map((fact) => (
                <div
                  key={fact.label}
                  className="px-3 sm:px-4 py-3 grid grid-cols-1 sm:grid-cols-[140px_1fr] gap-1 sm:gap-3"
                >
                  <dt className="text-[10px] font-black uppercase tracking-wider text-muted-foreground pt-0.5">
                    {fact.label}
                  </dt>
                  <dd className="text-sm text-foreground leading-relaxed break-words whitespace-pre-wrap [overflow-wrap:anywhere]">
                    {fact.value}
                  </dd>
                </div>
              ))}
            </dl>
          </div>

          {changedFields.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-xs font-black uppercase tracking-widest text-foreground">
                What changed ({changedFields.length} field{changedFields.length === 1 ? "" : "s"})
              </h4>
              <div className="bg-background border border-border rounded-2xl divide-y divide-border/70 text-xs">
                {changedFields.map((diff) => (
                  <div key={diff.field} className="px-3.5 py-2.5 grid grid-cols-1 sm:grid-cols-[130px_1fr] gap-1 sm:gap-3">
                    <span className="font-bold capitalize text-muted-foreground">{diff.field}</span>
                    <div className="flex flex-wrap items-center gap-1.5 break-words [overflow-wrap:anywhere]">
                      <span className="px-2 py-0.5 rounded bg-rose-500/10 text-rose-700 dark:text-rose-300 line-through">{diff.before}</span>
                      <span className="text-muted-foreground">→</span>
                      <span className="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 font-semibold">{diff.after}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {log.more && log.more.length > 0 && (
            <div>
              <p className="text-sm font-semibold text-foreground">Saved by the same press ({log.more.length})</p>
              <ul className="mt-2 divide-y divide-border rounded-xl border border-border text-sm">
                {log.more.map((one) => (
                  <li key={one.id} className="px-3 py-2">
                    <span className="block font-semibold text-foreground">{humanizeAuditActionBase(one.action, one)}</span>
                    {sayLine(one) && <span className="block break-words text-muted-foreground">{sayLine(one)}</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {!isResult && (log.old_values || log.new_values) && (
            <details className="group">
              <summary className="cursor-pointer text-xs font-bold text-muted-foreground hover:text-foreground">
                Technical payload (for support)
              </summary>
              <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs font-mono">
                <pre className="bg-destructive/10 border border-destructive/20 p-3 rounded-xl overflow-x-auto whitespace-pre-wrap text-[11px]">
                  {log.old_values
                    ? JSON.stringify(log.old_values, null, 2)
                    : log.old_value || "None"}
                </pre>
                <pre className="bg-emerald-500/10 border border-emerald-500/20 p-3 rounded-xl overflow-x-auto whitespace-pre-wrap text-[11px]">
                  {log.new_values
                    ? JSON.stringify(log.new_values, null, 2)
                    : log.new_value || "None"}
                </pre>
              </div>
            </details>
          )}
        </div>

        <div className="pt-2 pb-[max(0.25rem,env(safe-area-inset-bottom))] shrink-0 border-t border-border flex flex-wrap items-center justify-between gap-2">
          {resourceLink ? (
            <Link
              href={resourceLink.href}
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl border border-primary/30 bg-primary/10 hover:bg-primary/20 text-primary text-xs font-black transition-colors"
            >
              {resourceLink.label}
            </Link>
          ) : (
            <span />
          )}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopySummary}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 bg-muted hover:bg-muted/80 text-foreground border border-border rounded-xl text-xs font-bold transition-colors"
            >
              <ClipboardIcon className="w-3.5 h-3.5" />
              Copy Summary
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-6 py-2.5 bg-primary text-primary-foreground rounded-xl text-xs font-black uppercase tracking-widest hover:opacity-90 transition-opacity"
            >
              Close
            </button>
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
}

export default function ActivityLogsPage({
  embedded = false,
}: { embedded?: boolean } = {}) {
  const { profile, loading: authLoading } = useAuth();
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const hasLoadedRef = useRef(false);
  const [search, setSearch] = useState("");
  const [eventFilter, setEventFilter] = useState("");
  const [accessMethodFilter, setAccessMethodFilter] = useState("");
  const [quickFilterId, setQuickFilterId] = useState("all");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [selectedLog, setSelectedLog] = useState<AuditLog | null>(null);
  const LIMIT = 100;
  const [words, setWords] = useState("");
  const [schoolId, setSchoolId] = useState("");
  const [schools, setSchools] = useState<Array<{ id: string; name: string }>>([]);

  // This screen reads audit_logs, and audit_logs has no school_id — there is no
  // column to scope a tenant by, so it cannot be shown to anyone but an admin.
  // Both /api/activity-logs and its export enforce exactly that. The guard here
  // used to admit teachers and school accounts, which the sidebar never offered
  // and the API now refuses: anyone reaching the URL directly got a spinner and
  // a "Failed to load" toast instead of being told they lack access.
  const canViewAuditTrail = profile?.role === "admin";

  const load = useCallback(async () => {
    if (!canViewAuditTrail) return;
    if (hasLoadedRef.current) setRefreshing(true);
    else setLoading(true);
    try {
      const params = new URLSearchParams({
        type: "audit",
        page: String(page),
        limit: String(LIMIT),
      });
      if (eventFilter) params.set("event_type", eventFilter);
      if (accessMethodFilter) params.set("access_method", accessMethodFilter);
      if (from) params.set("from", from);
      if (to) params.set("to", to);
      if (words) params.set("q", words);
      if (schoolId) params.set("school_id", schoolId);

      const res = await fetch(`/api/activity-logs?${params}`);
      if (!res.ok) throw new Error("Failed to load");
      const json = await res.json();
      const mappedLogs = (json.data ?? []).map((l: any) => ({
        ...l,
        user_id: l.user_id || null,
        created_at: l.created_at || new Date().toISOString(),
      }));
      setLogs(mappedLogs);
      setTotal(json.total ?? 0);
      hasLoadedRef.current = true;
    } catch {
      toast.error("Failed to load logs");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [canViewAuditTrail, page, eventFilter, accessMethodFilter, from, to, words, schoolId]);

  // The whole record is searched, not only the lines on the screen.
  useEffect(() => {
    const wait = setTimeout(() => { setWords(search.trim()); setPage(1); }, 400);
    return () => clearTimeout(wait);
  }, [search]);

  useEffect(() => {
    if (!canViewAuditTrail) return;
    fetch("/api/schools").then((res) => (res.ok ? res.json() : null)).then((json) => setSchools([...(json?.data ?? [])].sort((a: any, b: any) => a.name.localeCompare(b.name)))).catch(() => {});
  }, [canViewAuditTrail]);

  useEffect(() => {
    if (!authLoading) load();
  }, [authLoading, load]);

  useEffect(() => {
    if (!autoRefresh || !canViewAuditTrail) return;
    const interval = setInterval(() => {
      load();
    }, 30000);
    return () => clearInterval(interval);
  }, [autoRefresh, canViewAuditTrail, load]);

  const applyQuickFilter = (id: string) => {
    const category = AUDIT_CATEGORIES.find((c) => c.id === id), check = CHECK_FILTERS.find((f) => f.id === id);
    setQuickFilterId(id);
    setEventFilter(check ? check.eventType : category ? askFor(category) : "");
    setAccessMethodFilter(check?.accessMethod ?? "");
    setPage(1);
  };

  const handleExportCSV = () => {
    const params = new URLSearchParams({ type: "audit" });
    if (eventFilter) params.set("event_type", eventFilter);
    if (accessMethodFilter) params.set("access_method", accessMethodFilter);
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    if (words) params.set("q", words);
    if (schoolId) params.set("school_id", schoolId);
    window.open(`/api/activity-logs/export?${params.toString()}`, "_blank");
    toast.success("Downloading audit trail CSV export…");
  };

  if (authLoading || !profile) {
    return (
      <div className="flex items-center justify-center min-h-[60vh] mobile-page-root">
        <div className="w-10 h-10 border-4 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!canViewAuditTrail) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4 mobile-page-root">
        <ShieldCheckIcon className="w-16 h-16 text-destructive/40" />
        <p className="text-muted-foreground text-lg font-semibold">
          Administrator access required
        </p>
        <p className="text-muted-foreground/70 text-sm max-w-sm text-center">
          The audit trail covers every school, so it is not scoped to one. Ask an
          administrator for the records you need.
        </p>
      </div>
    );
  }

  const filteredLogs: AuditLog[] = foldLines(logs);
  const inChecks = CHECK_FILTERS.some((f) => f.id === quickFilterId);
  const totalPages = Math.ceil(total / LIMIT);

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-7xl mx-auto text-foreground mobile-page-root">
      <div className="hidden print:block mb-6">
        <div
          style={{
            borderBottom: "2px solid #1e3a8a",
            paddingBottom: 12,
            marginBottom: 16,
            display: "flex",
            alignItems: "center",
            gap: 16,
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/logo.png"
            alt="Rillcod"
            style={{ width: 48, height: 48, objectFit: "contain" }}
          />
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 16, fontWeight: 900, color: "#1e3a8a" }}>
              RILLCOD TECHNOLOGIES
            </div>
            <div style={{ fontSize: 10, color: "#4b5563" }}>
              Coding Today, Innovating Tomorrow · Official System Activity
              Record
            </div>
            <div style={{ fontSize: 9, color: "#6b7280" }}>
              {brandContact.address} ·{" "}
              {brandContact.email}
            </div>
          </div>
          <div style={{ textAlign: "right" }}>
            <div
              style={{
                fontSize: 13,
                fontWeight: 900,
                color: "#1e3a8a",
                textTransform: "uppercase",
              }}
            >
              Audit Trail
            </div>
            <div style={{ fontSize: 9, color: "#6b7280" }}>
              Generated: {new Date().toLocaleString()}
            </div>
          </div>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 print:hidden">
        <div className={embedded ? "hidden" : "min-w-0"}>
          <h1 className="text-2xl font-bold text-foreground">Activity</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Who did what, where and when. {total.toLocaleString()} saved line{total === 1 ? "" : "s"}{words || schoolId || from || to || quickFilterId !== "all" ? " match what you picked" : ""}.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap print:hidden">
          <Link
            href="/dashboard/notifications"
            className="flex items-center gap-1.5 px-3 py-2 min-h-10 bg-card hover:bg-muted border border-border rounded-xl text-xs font-bold text-foreground transition-all shadow-sm"
            title="System Notification Center"
          >
            <BellIcon className="w-4 h-4 text-primary" />
            <span className="hidden sm:inline">Notifications</span>
          </Link>
          <button
            onClick={handleExportCSV}
            className="flex items-center gap-1.5 px-3 py-2 min-h-10 bg-card hover:bg-muted border border-border rounded-xl text-xs font-bold text-foreground transition-all shadow-sm"
            title="Export CSV"
          >
            <ArrowDownTrayIcon className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span className="hidden sm:inline">Export CSV</span>
            <span className="sm:hidden">CSV</span>
          </button>
          <button
            onClick={() => window.print()}
            className="hidden sm:flex items-center gap-1.5 px-3.5 py-2 bg-card hover:bg-muted border border-border rounded-xl text-xs font-bold text-foreground transition-all shadow-sm"
            title="Print Audit Report"
          >
            <PrinterIcon className="w-4 h-4 text-primary" />
            <span>Print Report</span>
          </button>
          <button
            onClick={load}
            className="flex items-center gap-1.5 px-3 py-2 min-h-10 bg-primary text-primary-foreground rounded-xl text-xs font-bold transition-all shadow-sm hover:opacity-90"
          >
            <ArrowPathIcon
              className={`w-4 h-4 ${loading || refreshing ? "animate-spin" : ""}`}
            />
            <span>{refreshing ? "Syncing…" : "Refresh"}</span>
          </button>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 print:hidden">
        <label className="flex items-center gap-2 text-xs font-bold text-muted-foreground cursor-pointer select-none">
          <input
            type="checkbox"
            checked={autoRefresh}
            onChange={(e) => setAutoRefresh(e.target.checked)}
            className="rounded border-input text-primary focus:ring-primary w-4 h-4 cursor-pointer"
          />
          <span>Auto-refresh (30s)</span>
          {autoRefresh && (
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping" />
          )}
        </label>
      </div>

      <div className="rounded-2xl border border-border bg-card/60 p-3 sm:p-4 space-y-3 print:hidden mobile-page-root">
        <select value={inChecks ? "checks" : quickFilterId} onChange={(e) => applyQuickFilter(e.target.value)} aria-label="What to show"
          className="min-h-11 w-full rounded-xl border border-input bg-background px-3 text-sm font-semibold text-foreground sm:hidden">
          <option value="all">Everything</option>
          {AUDIT_CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select>
        <div className="hidden flex-wrap gap-2 sm:flex">
          {[{ id: "all", label: "Everything", purpose: "Everything that was recorded." }, ...AUDIT_CATEGORIES].map((c) => (
            <button
              key={c.id}
              type="button"
              title={c.purpose}
              aria-pressed={quickFilterId === c.id || (c.id === "checks" && inChecks)}
              onClick={() => applyQuickFilter(c.id)}
              className={`min-h-11 rounded-lg border px-3 text-sm font-semibold sm:min-h-9 ${
                quickFilterId === c.id || (c.id === "checks" && inChecks)
                  ? "bg-primary text-primary-foreground border-primary"
                  : "bg-background text-foreground border-border hover:bg-muted"
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>
        {inChecks && (
          <div className="flex flex-wrap gap-2 border-l-2 border-primary pl-3">
            {CHECK_FILTERS.map((f) => (
              <button key={f.id} type="button" aria-pressed={quickFilterId === f.id} onClick={() => applyQuickFilter(f.id)}
                className={`min-h-11 rounded-lg border px-3 text-sm font-semibold sm:min-h-9 ${quickFilterId === f.id ? "border-primary text-primary" : "border-border text-foreground hover:bg-muted"}`}>
                {f.label}
              </button>
            ))}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="font-black uppercase tracking-wider text-muted-foreground mr-0.5">Range:</span>
          {([
            { label: "Today", days: 0 },
            { label: "Last 7 Days", days: 7 },
            { label: "Last 30 Days", days: 30 },
          ]).map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => {
                setFrom(lagosDay(preset.days));
                setTo(lagosDay());
                setPage(1);
              }}
              className="px-2.5 py-1 rounded-lg border border-border bg-background hover:border-primary/40 hover:text-primary font-bold transition-colors"
            >
              {preset.label}
            </button>
          ))}
          {(from || to) && (
            <button
              type="button"
              onClick={() => {
                setFrom("");
                setTo("");
                setPage(1);
              }}
              className="px-2 py-1 text-[11px] font-bold text-muted-foreground hover:text-foreground"
            >
              Clear dates
            </button>
          )}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <select value={schoolId} onChange={(e) => { setSchoolId(e.target.value); setPage(1); }} aria-label="School"
            className="min-h-11 rounded-xl border border-input bg-background px-3 text-sm text-foreground">
            <option value="">Every school</option>
            {schools.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <div className="relative sm:col-span-1">
            <MagnifyingGlassIcon className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Name of a person, class or school"
              className="w-full pl-10 pr-4 py-2.5 bg-background text-foreground border border-input rounded-xl text-sm placeholder:text-muted-foreground/50 focus:outline-none focus:ring-2 focus:ring-primary/20"
            />
          </div>
          <input
            type="date"
            value={from}
            onChange={(e) => {
              setFrom(e.target.value);
              setPage(1);
            }}
            className="px-4 py-2.5 bg-background text-foreground border border-input rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/20"
            aria-label="From date"
          />
          <input
            type="date"
            value={to}
            onChange={(e) => {
              setTo(e.target.value);
              setPage(1);
            }}
            className="px-4 py-2.5 bg-background text-foreground border border-input rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/20"
            aria-label="To date"
          />
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-20">
          <div className="w-10 h-10 border-4 border-primary border-t-transparent rounded-full animate-spin" />
        </div>
      ) : filteredLogs.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 gap-3 border border-dashed border-border rounded-xl bg-card/40">
          <DocumentTextIcon className="w-12 h-12 text-muted-foreground/30" />
          <p className="text-muted-foreground text-sm font-semibold">
            {words ? `Nothing was found for “${words}”.` : "Nothing was recorded for what you picked."}
          </p>
          {quickFilterId !== "all" && (
            <button
              type="button"
              onClick={() => applyQuickFilter("all")}
              className="text-xs font-bold text-primary hover:underline"
            >
              Show everything
            </button>
          )}
        </div>
      ) : (
        <div className="border border-border rounded-xl overflow-hidden bg-card shadow-sm">
          {/* Mobile cards — summary wraps fully */}
          <div className="md:hidden divide-y divide-border">
            {filteredLogs.map((log) => {
              const label = humanizeAuditActionBase(log.action, log);
              const who = formatAuditWho(log);
              const access = getAuditAccessMethod(log);
              const role = getAuditViewerRole(log);
              const isResult = isResultCheckAction(log.action);
              const change = sayLine(log);
              const summaryText =
                isResult && change
                  ? change
                      .replace(
                        /^(Admin|Teacher|School staff|Linked parent(?: \(signed in\))?|Visitor)(?: · [^·]+)? · /i,
                        ""
                      )
                      .replace(
                        /\svia (QR code scan|typed RC number|shared link|result check)/i,
                        ""
                      )
                  : change;
              const student = formatAuditItem(log);
              const timeLabel = new Date(log.created_at).toLocaleString(
                "en-GB",
                {
                  day: "2-digit",
                  month: "short",
                  hour: "2-digit",
                  minute: "2-digit",
                }
              );

              return (
                <button
                  key={log.id}
                  type="button"
                  onClick={() => setSelectedLog(log)}
                  className="w-full text-left p-3.5 space-y-2.5 hover:bg-muted/40 active:bg-muted/60 transition-colors"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="text-[10px] font-mono text-muted-foreground tabular-nums">
                        {timeLabel}
                      </p>
                      <p className="text-sm font-semibold text-foreground leading-snug mt-0.5 break-words [overflow-wrap:anywhere]">
                        {label}
                      </p>
                    </div>
                    <EyeIcon className="w-4 h-4 text-muted-foreground shrink-0 mt-1" />
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <CategoryChip action={log.action} />
                    {access?.method && access.method !== "unknown" && (
                      <AccessMethodChip
                        method={access.method}
                        label={access.shortLabel || access.label}
                      />
                    )}
                    {isResult ? (
                      <ViewerRoleChip role={role} />
                    ) : (
                      log.portal_users?.role && (
                        <span className="text-[10px] text-muted-foreground capitalize border border-border rounded-md px-1.5 py-0.5">
                          {log.portal_users.role}
                        </span>
                      )
                    )}
                  </div>

                  <div className="rounded-lg bg-muted/40 px-3 py-2 space-y-1">
                    <p className="text-xs font-semibold text-foreground break-words [overflow-wrap:anywhere]">
                      {who.title}
                    </p>
                    {who.subtitle && (
                      <p className="text-[11px] text-muted-foreground break-words [overflow-wrap:anywhere]">
                        {who.subtitle}
                      </p>
                    )}
                    {student && (
                      <p className="text-[11px] text-foreground/80 break-words [overflow-wrap:anywhere]">
                        <span className="text-muted-foreground">About: </span>
                        {student}
                      </p>
                    )}
                  </div>

                  {summaryText && (
                    <p className="text-[11px] text-muted-foreground leading-relaxed break-words whitespace-pre-wrap [overflow-wrap:anywhere]">
                      {summaryText}
                    </p>
                  )}
                </button>
              );
            })}
          </div>

          {/* Desktop datasheet */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full min-w-[920px] text-left border-collapse table-fixed">
              <thead>
                <tr className="bg-muted/70 border-b border-border">
                  <th className="px-3 py-2.5 text-[10px] font-black uppercase tracking-wider text-muted-foreground whitespace-nowrap sticky left-0 bg-muted/95 z-10 w-[108px]">
                    Time
                  </th>
                  <th className="px-3 py-2.5 text-[10px] font-black uppercase tracking-wider text-muted-foreground w-[140px]">
                    Event
                  </th>
                  <th className="px-3 py-2.5 text-[10px] font-black uppercase tracking-wider text-muted-foreground w-[88px]">
                    How
                  </th>
                  <th className="px-3 py-2.5 text-[10px] font-black uppercase tracking-wider text-muted-foreground w-[88px]">
                    Role
                  </th>
                  <th className="px-3 py-2.5 text-[10px] font-black uppercase tracking-wider text-muted-foreground w-[150px]">
                    Who
                  </th>
                  <th className="px-3 py-2.5 text-[10px] font-black uppercase tracking-wider text-muted-foreground w-[140px]">
                    About
                  </th>
                  <th className="px-3 py-2.5 text-[10px] font-black uppercase tracking-wider text-muted-foreground">
                    Summary
                  </th>
                  <th className="px-3 py-2.5 text-[10px] font-black uppercase tracking-wider text-muted-foreground text-right print:hidden w-14">
                    View
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredLogs.map((log, idx) => {
                  const label = humanizeAuditActionBase(log.action, log);
                  const who = formatAuditWho(log);
                  const access = getAuditAccessMethod(log);
                  const role = getAuditViewerRole(log);
                  const isResult = isResultCheckAction(log.action);
                  const change = sayLine(log);
                  const summaryText =
                    isResult && change
                      ? change
                          .replace(
                            /^(Admin|Teacher|School staff|Linked parent(?: \(signed in\))?|Visitor)(?: · [^·]+)? · /i,
                            ""
                          )
                          .replace(
                            /\svia (QR code scan|typed RC number|shared link|result check)/i,
                            ""
                          )
                      : change;
                  const timeLabel = new Date(log.created_at).toLocaleString(
                    "en-GB",
                    {
                      day: "2-digit",
                      month: "short",
                      year: "2-digit",
                      hour: "2-digit",
                      minute: "2-digit",
                    }
                  );
                  const rowBg = idx % 2 === 0 ? "bg-card" : "bg-muted/25";

                  return (
                    <tr
                      key={log.id}
                      onClick={() => setSelectedLog(log)}
                      className={`${rowBg} border-b border-border/60 hover:bg-primary/5 cursor-pointer transition-colors`}
                    >
                      <td
                        className={`px-3 py-2.5 text-[11px] font-mono text-muted-foreground whitespace-nowrap sticky left-0 z-[1] align-top ${rowBg}`}
                      >
                        {timeLabel}
                      </td>
                      <td className="px-3 py-2.5 align-top space-y-1">
                        <span
                          className="block text-xs font-semibold text-foreground leading-snug break-words [overflow-wrap:anywhere]"
                          title={label}
                        >
                          {label}
                        </span>
                        <CategoryChip action={log.action} />
                      </td>
                      <td className="px-3 py-2.5 align-top">
                        {access?.method && access.method !== "unknown" ? (
                          <AccessMethodChip
                            method={access.method}
                            label={access.shortLabel || access.label}
                          />
                        ) : (
                          <span className="text-muted-foreground/40 text-xs">
                            —
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 align-top">
                        {isResult ? (
                          <ViewerRoleChip role={role} />
                        ) : (
                          <span className="text-[11px] text-muted-foreground capitalize">
                            {log.portal_users?.role || "—"}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 align-top">
                        <p className="text-xs font-semibold text-foreground leading-snug break-words [overflow-wrap:anywhere]">
                          {who.title}
                        </p>
                        {who.subtitle && (
                          <p className="text-[10px] text-muted-foreground break-words [overflow-wrap:anywhere] mt-0.5">
                            {who.subtitle}
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-2.5 align-top text-xs text-foreground/85 font-medium">
                        <span
                          className="break-words [overflow-wrap:anywhere] leading-snug"
                          title={formatAuditItem(log) || undefined}
                        >
                          {formatAuditItem(log) || "—"}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 align-top">
                        {summaryText ? (
                          <span
                            className="block text-[11px] text-muted-foreground leading-relaxed break-words whitespace-pre-wrap [overflow-wrap:anywhere]"
                            title={change || undefined}
                          >
                            {summaryText}
                          </span>
                        ) : (
                          <span className="text-muted-foreground/40 text-xs">
                            —
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 align-top text-right print:hidden">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedLog(log);
                          }}
                          className="inline-flex items-center justify-center p-1.5 text-muted-foreground hover:text-primary hover:bg-muted rounded-md transition-colors"
                          title="Open row details"
                        >
                          <EyeIcon className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="px-3 py-2 border-t border-border bg-muted/40 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground print:hidden">
            <span>
              {filteredLogs.length} on this page, made from {logs.length} saved line{logs.length === 1 ? "" : "s"}
            </span>
            <span className="hidden sm:inline">
              Tap a row for full details · CSV export available above
            </span>
          </div>
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-3 print:hidden">
          <button
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={page === 1}
            className="p-2 bg-card hover:bg-muted border border-border rounded-xl disabled:opacity-40 transition-all text-foreground"
          >
            <ChevronLeftIcon className="w-4 h-4" />
          </button>
          <span className="text-xs text-muted-foreground font-bold uppercase tracking-widest">
            Page {page} of {totalPages}
          </span>
          <button
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            disabled={page === totalPages}
            className="p-2 bg-card hover:bg-muted border border-border rounded-xl disabled:opacity-40 transition-all text-foreground"
          >
            <ChevronRightIcon className="w-4 h-4" />
          </button>
        </div>
      )}

      <AnimatePresence>
        {selectedLog && (
          <AuditInspectorModal
            log={selectedLog}
            onClose={() => setSelectedLog(null)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
