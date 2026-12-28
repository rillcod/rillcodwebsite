"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { SchoolReportLibrary } from "@/components/school-reports/SchoolReportLibrary";
import type {
  AcademicTerm,
  ReportListItem,
} from "@/lib/school-reports/ui/types";

type StatusFilter = "all" | "draft" | "published" | "archived";
const LIBRARY_PAGE_SIZE = 12;
const QUIET = "inline-flex min-h-11 items-center justify-center rounded-xl border border-border px-4 text-sm font-semibold text-foreground hover:bg-muted";
const PICK = "min-h-11 rounded-xl border border-border bg-background px-3 text-base font-semibold text-foreground sm:text-sm";

export default function SchoolReportsLibraryPage() {
  const [reports, setReports] = useState<ReportListItem[]>([]);
  const [terms, setTerms] = useState<AcademicTerm[]>([]);
  const [role, setRole] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [working, setWorking] = useState("");
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [termFilter, setTermFilter] = useState("");
  const [page, setPage] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const hasLoadedRef = useRef(false);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 220);
    return () => clearTimeout(timer);
  }, [search]);

  const canManage = role === "admin" || role === "teacher";
  const isSchool = role === "school";

  const load = useCallback(async () => {
    if (!hasLoadedRef.current) setLoading(true);
    else setRefreshing(true);
    setError("");
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: String(LIBRARY_PAGE_SIZE),
        status: statusFilter,
      });
      if (debouncedSearch.trim()) params.set("search", debouncedSearch.trim());
      if (termFilter) params.set("academicTermId", termFilter);
      const response = await fetch(
        `/api/school-performance-reports?${params.toString()}`,
        { cache: "no-store" }
      );
      const json = await response.json();
      if (!response.ok)
        throw new Error(json.error || "Unable to load reports.");
      setReports(json.data || []);
      setTerms(json.terms || []);
      setRole(json.role || "");
      setTotalCount(json.meta?.total ?? json.data?.length ?? 0);
      setHasMore(Boolean(json.meta?.hasMore));
      hasLoadedRef.current = true;
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : "Unable to load reports."
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [page, debouncedSearch, statusFilter, termFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, statusFilter, termFilter]);

  async function deleteReportById(report: ReportListItem) {
    if (report.status === "published") {
      setError(
        "Withdraw this published report first, then you can delete the draft."
      );
      return;
    }
    if (
      !window.confirm(
        `Delete "${report.title}" permanently? This removes the draft book for ${report.school_name} and cannot be undone.`
      )
    ) {
      return;
    }
    setWorking("delete");
    setError("");
    try {
      const response = await fetch(
        `/api/school-performance-reports/${report.id}`,
        { method: "DELETE" }
      );
      const json = await response.json();
      if (!response.ok)
        throw new Error(json.error || "Unable to delete report.");
      setReports((prev) => prev.filter((item) => item.id !== report.id));
      setTotalCount((c) => Math.max(0, c - 1));
      void load();
    } catch (deleteError) {
      setError(
        deleteError instanceof Error
          ? deleteError.message
          : "Unable to delete report."
      );
    } finally {
      setWorking("");
    }
  }

  return (
    <div className="mx-auto max-w-7xl space-y-5 p-4 sm:p-6 lg:p-8 mobile-page-root">
      <header className="space-y-5 rounded-3xl border border-border bg-card p-5 text-foreground sm:p-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <h1 className="text-2xl font-bold leading-tight sm:text-4xl">School reports</h1>
            <p role="status" className="mt-1 text-muted-foreground">{refreshing ? "Opening…" : loading ? "" : `${totalCount} ${totalCount === 1 ? "report" : "reports"}`}</p>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:flex">
            {canManage ? (
              <>
                <Link href="/dashboard/school-reports/new" className="inline-flex min-h-11 items-center justify-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90">New report</Link>
                <Link href="/dashboard/results" className={QUIET}>Report cards</Link>
              </>
            ) : isSchool ? <Link href="/dashboard" className={`${QUIET} col-span-2`}>How the school is doing</Link> : null}
          </div>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input aria-label="Find a report" type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Find a report" className="min-h-11 min-w-0 rounded-xl border border-border bg-background px-3 text-base text-foreground placeholder:text-muted-foreground sm:flex-1 sm:text-sm" />
          <select aria-label="Term" value={termFilter} onChange={(e) => setTermFilter(e.target.value)} className={PICK}>
            <option value="">All terms</option>
            {terms.map((term) => <option key={term.id} value={term.id}>{term.term_label} {term.academic_year}</option>)}
          </select>
          {canManage && (
            <select aria-label="Which reports" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as StatusFilter)} className={PICK}>
              <option value="all">All reports</option><option value="published">Published</option><option value="draft">Not published yet</option><option value="archived">Put away</option>
            </select>
          )}
        </div>
      </header>

      {error ? (
        <p
          role="alert"
          className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-600 dark:text-rose-400"
        >
          {error}
        </p>
      ) : null}

      <SchoolReportLibrary
        reports={reports}
        role={role}
        canManage={canManage}
        loading={loading}
        working={working}
        onDelete={deleteReportById}
        page={page}
        pageSize={LIBRARY_PAGE_SIZE}
        totalCount={totalCount}
        hasMore={hasMore}
        onPageChange={setPage}
      />
    </div>
  );
}
