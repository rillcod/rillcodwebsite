// @refresh reset
"use client";

import { allRows } from '@/lib/supabase/fetch-all-rows';
import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { PeopleTabs } from "@/components/people/PeopleTabs";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/contexts/auth-context";
import { createClient } from "@/lib/supabase/client";
import {
  CheckCircleIcon,
  AcademicCapIcon,
  PlusIcon,
  BuildingOfficeIcon,
  PencilSquareIcon,
  EnvelopeIcon,
  MagnifyingGlassIcon,
  XMarkIcon,
  ArrowPathIcon,
  KeyIcon,
  ShieldCheckIcon,
  ClipboardIcon,
  ExclamationTriangleIcon,
  PhoneIcon,
  ArrowsRightLeftIcon,
  EllipsisVerticalIcon,
} from "@/lib/icons";
import { generateTempPassword } from "@/lib/utils/password";
import { TeacherSwapModal } from "@/components/teachers/TeacherSwapModal";
import { toast } from "sonner";

export default function TeacherDashboardPage() {
  const { profile, loading: authLoading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!authLoading && profile?.role === "teacher") {
      router.replace("/dashboard");
    }
  }, [authLoading, profile?.role, router]);

  if (authLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background mobile-page-root">
        <div className="flex flex-col items-center gap-4">
          <div className="w-14 h-14 border-4 border-primary border-t-transparent rounded-full animate-spin" />
          <p className="text-muted-foreground text-sm font-medium tracking-widest uppercase">
            Loading Portal…
          </p>
        </div>
      </div>
    );
  }

  // ── ADMIN VIEW: Separate Manager View ──
  if (profile?.role === "admin") return <AdminTeacherView />;

  // Teachers use the main dashboard — avoid a duplicate personal home here.
  if (profile?.role === "teacher") return null;

  // ── ALL OTHER ROLES: No access ──
  return (
    <div className="min-h-screen flex items-center justify-center bg-background mobile-page-root">
      <p className="text-muted-foreground">
        You don&apos;t have access to this page.
      </p>
    </div>
  );
}


/* ════════════════════════════════════════════════════════════
   ADMIN VIEW — Full teacher roster
════════════════════════════════════════════════════════════ */
function AdminTeacherView() {
  const { profile, loading: authLoading } = useAuth();
  const [teachers, setTeachers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const hasLoadedRef = useRef(false);
  const [search, setSearch] = useState(useSearchParams().get('search') ?? '');
  const [schoolSearch, setSchoolSearch] = useState("");
  const [schoolFilter, setSchoolFilter] = useState<
    "all" | "unassigned" | string
  >("all");
  const [statusFilter, setStatusFilter] = useState<
    "all" | "active" | "inactive"
  >("all");
  const [showInvite, setShowInvite] = useState(false);
  const [inviteForm, setInviteForm] = useState({
    full_name: "",
    email: "",
    phone: "",
    subject: "",
    password: "",
  });
  const [inviting, setInviting] = useState(false);
  const [inviteErr, setInviteErr] = useState("");
  const [inviteOk, setInviteOk] = useState("");
  const [toggling, setToggling] = useState<string | null>(null);
  const [resetTarget, setResetTarget] = useState<{
    id: string;
    name: string;
    email?: string;
  } | null>(null);
  const [resetPw, setResetPw] = useState("");
  const [showResetPw, setShowResetPw] = useState(true);
  const [resetDonePw, setResetDonePw] = useState<string | null>(null);
  const [resetCopied, setResetCopied] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [resetMsg, setResetMsg] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);
  const [credentials, setCredentials] = useState<{
    email: string;
    tempPassword: string;
    name: string;
    phone?: string;
  } | null>(null);
  const [editingTeacher, setEditingTeacher] = useState<any | null>(null);
  const [swapTarget, setSwapTarget] = useState<any | null>(null);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [schools, setSchools] = useState<any[]>([]);
  const [selectedSchools, setSelectedSchools] = useState<string[]>([]);
  const [staffDeployment, setStaffDeployment] = useState<Record<string, any[]>>(
    {}
  );

  const load = async () => {
    if (hasLoadedRef.current) setRefreshing(true);
    else setLoading(true);
    const db = createClient();
    try {
      // Global admin roster via service-role API (not scoped by admin school_id).
      const res = await fetch("/api/portal-users?role=teacher", {
        cache: "no-store",
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Failed to load teachers");

      const list = (json.data ?? []) as any[];
      const teacherIds = list.map((t) => t.id).filter(Boolean);

      // Hydrate phone + teacher_schools (API list select does not embed deployments).
      const phoneById: Record<string, string | null> = {};
      const assignmentsMap: Record<string, any[]> = {};
      if (teacherIds.length > 0) {
        const chunkSize = 100;
        for (let i = 0; i < teacherIds.length; i += chunkSize) {
          const chunk = teacherIds.slice(i, i + chunkSize);
          const [{ data: phones }, { data: assignments, error: assignErr }] =
            await Promise.all([
              allRows(db.from("portal_users").select("id, phone").in("id", chunk)),
              db
                .from("teacher_schools")
                .select("id, teacher_id, school_id, schools(name)")
                .in("teacher_id", chunk),
            ]);
          if (assignErr)
            console.error("Error fetching teacher schools:", assignErr);
          (phones ?? []).forEach((p: any) => {
            phoneById[p.id] = p.phone ?? null;
          });
          (assignments ?? []).forEach((a: any) => {
            if (!a.teacher_id) return;
            if (!assignmentsMap[a.teacher_id])
              assignmentsMap[a.teacher_id] = [];
            assignmentsMap[a.teacher_id].push(a);
          });
        }
      }

      const enriched = list.map((t) => ({
        ...t,
        phone: phoneById[t.id] ?? t.phone ?? null,
        teacher_schools: assignmentsMap[t.id] ?? [],
      }));

      const { data: schoolsData, error: schoolsErr } = await db
        .from("schools")
        .select("id, name")
        .order("name");
      if (schoolsErr) console.error("Error fetching schools:", schoolsErr);

      setTeachers(enriched);
      setSchools((schoolsData as any) ?? []);
      setStaffDeployment(assignmentsMap);
      hasLoadedRef.current = true;
    } catch (e: any) {
      console.error("Error fetching teachers:", e);
      toast.error(e?.message || "Failed to load teachers");
      if (!hasLoadedRef.current) {
        setTeachers([]);
        setStaffDeployment({});
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const [promoting, setPromoting] = useState<string | null>(null);

  if (authLoading || !profile) {
    return null;
  }

  const toggleActive = async (id: string, current: boolean) => {
    setToggling(id);
    try {
      const res = await fetch(`/api/portal-users/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_active: !current }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Failed to update status");
      setTeachers((prev) =>
        prev.map((t) => (t.id === id ? { ...t, is_active: !current } : t))
      );
    } catch (e: any) {
      toast.error(e.message || "Failed to update teacher status");
    } finally {
      setToggling(null);
    }
  };

  const sendInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteForm.full_name || !inviteForm.email) {
      setInviteErr("Full name and email are required.");
      return;
    }
    setInviting(true);
    setInviteErr("");
    setInviteOk("");
    try {
      const payload = {
        full_name: inviteForm.full_name,
        email: inviteForm.email,
        phone: inviteForm.phone || null,
        role: "teacher",
        is_active: true,
        ...(inviteForm.subject
          ? { bio: `Subject: ${inviteForm.subject}` }
          : {}),
      };

      let newTeacherId = "";

      if (editingTeacher) {
        const res = await fetch(`/api/portal-users/${editingTeacher.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...payload,
            updated_at: new Date().toISOString(),
          }),
        });
        if (!res.ok) {
          const j = await res.json();
          throw new Error(j.error || "Update failed");
        }
        setInviteOk(`Teacher ${inviteForm.full_name} updated successfully.`);
        newTeacherId = editingTeacher.id;
        setEditingTeacher(null);
      } else {
        const chosenSchools = [...selectedSchools];
        const tempPassword =
          inviteForm.password.trim() || generateTempPassword();
        if (!chosenSchools.length) {
          throw new Error(
            "Assign at least one school before creating the teacher account."
          );
        }
        const primarySchoolId = chosenSchools[0];
        const res = await fetch("/api/auth/signup", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email: inviteForm.email.trim(),
            password: tempPassword,
            fullName: inviteForm.full_name.trim(),
            role: "teacher",
            school_id: primarySchoolId,
            ...(inviteForm.phone.trim() ? { phone: inviteForm.phone.trim() } : {}),
            ...(inviteForm.subject.trim() ? { bio: `Subject: ${inviteForm.subject.trim()}` } : {}),
          }),
        });

        const json = await res.json();
        if (!res.ok)
          throw new Error(json.error ?? "Failed to create teacher account");
        newTeacherId = json.user_id;

        setCredentials({
          email: inviteForm.email.trim(),
          tempPassword,
          name: inviteForm.full_name.trim(),
          phone: inviteForm.phone.trim() || undefined,
        });
        toast.success(`Teacher account created for ${inviteForm.full_name.trim()}`);
      }

      const finalSelectedSchools = [...selectedSchools];
      const wasEditing = Boolean(editingTeacher);
      setInviteForm({
        full_name: "",
        email: "",
        phone: "",
        subject: "",
        password: "",
      });
      setSelectedSchools([]);
      setSchoolSearch("");
      setShowInvite(false);

      if (newTeacherId) {
        // Sync assignments in parallel (faster & cleaner)
        const existingAssignments = wasEditing
          ? staffDeployment[newTeacherId] || []
          : [];
        const toRemove = existingAssignments.filter(
          (a) => !finalSelectedSchools.includes(a.school_id)
        );
        const toAdd = finalSelectedSchools.filter(
          (sid) => !existingAssignments.some((a) => a.school_id === sid)
        );

        await Promise.all([
          ...toRemove.map((a) =>
            fetch("/api/teacher-schools", {
              method: "DELETE",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ id: a.id }),
            })
          ),
          ...toAdd.map((sid) =>
            fetch("/api/teacher-schools", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ teacher_id: newTeacherId, school_id: sid }),
            })
          ),
        ]);
      }
      if (wasEditing) toast.success(`Updated ${inviteForm.full_name.trim()}`);
      void load();
    } catch (err: any) {
      setInviteErr(err?.message ?? "Failed to save teacher.");
    } finally {
      setInviting(false);
    }
  };

  const handlePromoteToAdmin = async (t: any) => {
    if (
      !confirm(
        `Promote ${t.full_name} to Admin? They will have full platform access and will no longer appear in the teachers list.`
      )
    )
      return;
    setPromoting(t.id);
    try {
      const res = await fetch(`/api/portal-users/${t.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: "admin" }),
      });
      if (!res.ok) {
        const j = await res.json();
        throw new Error(j.error || "Failed to promote");
      }
      setTeachers((prev) => prev.filter((x) => x.id !== t.id));
      toast.success(`Promoted ${t.full_name} to Admin`);
    } catch (err: any) {
      toast.error(err.message ?? "Failed to promote");
    } finally {
      setPromoting(null);
    }
  };

  const startEdit = (t: any) => {
    setEditingTeacher(t);
    setInviteForm({
      full_name: t.full_name || "",
      email: t.email || "",
      phone: t.phone || "",
      subject: "",
      password: "",
    });
    setSelectedSchools((staffDeployment[t.id] ?? []).map((a) => a.school_id));
    setShowInvite(true);
  };

  const handleResetPw = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget || resetPw.length < 8) return;
    setResetting(true);
    setResetMsg(null);
    try {
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: resetTarget.id, newPassword: resetPw }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed");
      setResetDonePw(resetPw);
      setResetCopied(false);
      setResetMsg({
        ok: true,
        text: `Password updated for ${resetTarget.name}. Copy and share it below.`,
      });
    } catch (err: any) {
      setResetMsg({ ok: false, text: err.message });
    } finally {
      setResetting(false);
    }
  };

  const filtered = teachers.filter((t) => {
    const q = search.toLowerCase().trim();
    const matchesSearch =
      !q ||
      (t.full_name ?? "").toLowerCase().includes(q) ||
      (t.email ?? "").toLowerCase().includes(q) ||
      (t.phone ?? "").toLowerCase().includes(q);
    if (!matchesSearch) return false;

    if (statusFilter === "active" && !t.is_active) return false;
    if (statusFilter === "inactive" && t.is_active) return false;

    const deploys = staffDeployment[t.id] ?? [];
    if (schoolFilter === "unassigned") return deploys.length === 0;
    if (schoolFilter !== "all") {
      return (
        deploys.some((a: any) => a.school_id === schoolFilter) ||
        t.school_id === schoolFilter
      );
    }
    return true;
  });

  const activeCount = teachers.filter((t) => t.is_active).length;
  const inactiveCount = teachers.length - activeCount;
  const hasActiveFilters =
    search.trim() !== "" || schoolFilter !== "all" || statusFilter !== "all";

  return (
    <div className="min-h-screen space-y-4 bg-background text-foreground mobile-page-root">
      <PeopleTabs />
      {/* Credentials Modal */}
      {credentials && (
        <div className="mobile-native-dialog fixed inset-0 z-[60] bg-foreground/35 backdrop-blur-sm flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" className="bg-card border border-border rounded-xl w-full max-w-md shadow-2xl overflow-hidden">
            <div className="p-6 border-b border-border flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-emerald-500/20 border border-emerald-500/30 rounded-xl flex items-center justify-center">
                  <ShieldCheckIcon className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                </div>
                <div>
                  <h3 className="font-bold text-foreground">
                    Teacher Account Created
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    Credentials for {credentials.name}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setCredentials(null)}
                className="p-2 hover:bg-muted rounded-xl transition-colors"
              >
                <XMarkIcon className="w-5 h-5 text-muted-foreground" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div className="bg-amber-500/10 border border-amber-500/20 rounded-xl p-3 text-xs text-amber-700 dark:text-amber-300 flex items-start gap-2">
                <ExclamationTriangleIcon className="w-4 h-4 flex-shrink-0 mt-0.5" />
                <span>
                  Copy these now. The teacher should change their password on
                  first login.
                </span>
              </div>
              {[
                { label: "Login Email", value: credentials.email },
                {
                  label: "Temporary Password",
                  value: credentials.tempPassword,
                },
              ].map(({ label, value }) => (
                <div key={label}>
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-widest mb-1.5">
                    {label}
                  </p>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 px-4 py-2.5 bg-card shadow-sm border border-border rounded-xl text-foreground font-mono text-sm select-all">
                      {value}
                    </code>
                    <button
                      onClick={() => navigator.clipboard.writeText(value)}
                      className="p-2.5 bg-card shadow-sm hover:bg-muted border border-border rounded-xl text-muted-foreground hover:text-foreground transition-colors"
                    >
                      <ClipboardIcon className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    const msg = `Welcome to Rillcod Academy, ${credentials.name}!\n\nPortal Login: https://rillcod.com/login\nEmail: ${credentials.email}\nTemporary Password: ${credentials.tempPassword}\n\nPlease sign in and change your password on first login.`;
                    const digits = (credentials.phone || "").replace(/[^0-9]/g, "");
                    const target = digits.length >= 10 ? (digits.startsWith("0") ? `234${digits.slice(1)}` : digits) : "";
                    window.open(
                      target
                        ? `https://wa.me/${target}?text=${encodeURIComponent(msg)}`
                        : `https://wa.me/?text=${encodeURIComponent(msg)}`,
                      "_blank",
                      "noopener,noreferrer",
                    );
                  }}
                  className="w-full flex items-center justify-center gap-2 py-3 bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-bold rounded-xl transition-all"
                >
                  <PhoneIcon className="w-4 h-4" /> Send via WhatsApp
                </button>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(
                      `Welcome to Rillcod Academy, ${credentials.name}\nLogin: https://rillcod.com/login\nEmail: ${credentials.email}\nPassword: ${credentials.tempPassword}`
                    );
                    toast.success("Login credentials copied");
                    setCredentials(null);
                  }}
                  className="w-full flex items-center justify-center gap-2 py-3 bg-primary hover:bg-primary/90 text-primary-foreground text-sm font-bold rounded-xl transition-all"
                >
                  <ClipboardIcon className="w-4 h-4" /> Copy &amp; Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5">
        {/* Compact Header & Live Summary */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight flex items-center gap-2.5">
              <AcademicCapIcon className="w-7 h-7 text-primary shrink-0" />
              Teachers
            </h1>
            <p className="text-muted-foreground text-sm mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span>{teachers.length} total</span>
              <span>·</span>
              <span className="text-emerald-600 dark:text-emerald-400 font-semibold">{activeCount} active</span>
              {inactiveCount > 0 && (
                <>
                  <span>·</span>
                  <span className="text-rose-600 dark:text-rose-400 font-semibold">{inactiveCount} inactive</span>
                </>
              )}
              {hasActiveFilters && (
                <>
                  <span>·</span>
                  <span className="text-foreground font-semibold">showing {filtered.length}</span>
                </>
              )}
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => load()}
              className="flex items-center gap-2 px-3.5 py-2.5 bg-card hover:bg-muted border border-border text-sm font-bold rounded-xl transition-all"
              title="Refresh roster"
            >
              <ArrowPathIcon
                className={`w-4 h-4 ${loading || refreshing ? "animate-spin" : ""}`}
              />
              <span className="hidden sm:inline">{refreshing ? "Syncing…" : "Refresh"}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setEditingTeacher(null);
                setSelectedSchools([]);
                setSchoolSearch("");
                setInviteErr("");
                setInviteOk("");
                setInviteForm({
                  full_name: "",
                  email: "",
                  phone: "",
                  subject: "",
                  password: generateTempPassword(),
                });
                setShowInvite(true);
              }}
              className="flex items-center gap-2 px-4 py-2.5 bg-primary hover:bg-primary/90 text-primary-foreground text-sm font-bold rounded-xl transition-all shadow-sm"
            >
              <PlusIcon className="w-4 h-4" /> Add Teacher
            </button>
          </div>
        </div>

        {/* Interactive 4-Card Teacher Overview Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <button
            type="button"
            onClick={() => { setStatusFilter("all"); setSchoolFilter("all"); }}
            className={`text-left rounded-2xl border p-3.5 transition-colors ${
              statusFilter === "all" && schoolFilter === "all"
                ? "border-primary/40 bg-primary/[0.06]"
                : "border-border bg-card hover:border-primary/30"
            }`}
          >
            <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Total Staff</p>
            <p className="text-xl font-black text-foreground tabular-nums mt-0.5">{teachers.length}</p>
            <p className="text-[11px] text-muted-foreground mt-0.5">All teacher accounts</p>
          </button>
          <button
            type="button"
            onClick={() => { setStatusFilter("active"); setSchoolFilter("all"); }}
            className={`text-left rounded-2xl border p-3.5 transition-colors ${
              statusFilter === "active" && schoolFilter === "all"
                ? "border-emerald-500/40 bg-emerald-500/10"
                : "border-border bg-card hover:border-emerald-500/30"
            }`}
          >
            <p className="text-[10px] font-black uppercase tracking-widest text-emerald-700 dark:text-emerald-400">Active</p>
            <p className="text-xl font-black text-emerald-700 dark:text-emerald-300 tabular-nums mt-0.5">{activeCount}</p>
            <p className="text-[11px] text-muted-foreground mt-0.5">{inactiveCount} paused</p>
          </button>
          <div className="rounded-2xl border border-border bg-card p-3.5">
            <p className="text-[10px] font-black uppercase tracking-widest text-primary">Deployed</p>
            <p className="text-xl font-black text-foreground tabular-nums mt-0.5">
              {teachers.filter((t) => (t.teacher_schools ?? []).length > 0).length}
            </p>
            <p className="text-[11px] text-muted-foreground mt-0.5">Assigned to 1+ school</p>
          </div>
          <button
            type="button"
            onClick={() => { setSchoolFilter("unassigned"); setStatusFilter("all"); }}
            className={`text-left rounded-2xl border p-3.5 transition-colors ${
              schoolFilter === "unassigned"
                ? "border-amber-500/40 bg-amber-500/15"
                : "border-border bg-card hover:border-amber-500/30"
            }`}
          >
            <p className="text-[10px] font-black uppercase tracking-widest text-amber-800 dark:text-amber-300">Unassigned</p>
            <p className="text-xl font-black text-foreground tabular-nums mt-0.5">
              {teachers.filter((t) => (t.teacher_schools ?? []).length === 0).length}
            </p>
            <p className="text-[11px] text-muted-foreground mt-0.5">Click to view &amp; assign</p>
          </button>
        </div>

        {/* Toolbar */}
        <div className="rounded-2xl border border-border bg-card/60 p-3 sm:p-4 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="relative sm:col-span-1">
              <MagnifyingGlassIcon className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <input aria-label="Search teachers"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name, email, phone…"
                className="w-full pl-10 pr-4 py-2.5 bg-background border border-input rounded-xl text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 placeholder:text-muted-foreground/50"
              />
            </div>
            <select
              value={schoolFilter}
              onChange={(e) => setSchoolFilter(e.target.value)}
              className="px-3 py-2.5 bg-background border border-input rounded-xl text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20"
              aria-label="Filter by school"
            >
              <option value="all">All schools</option>
              <option value="unassigned">Unassigned</option>
              {schools.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as "all" | "active" | "inactive")
              }
              className="px-3 py-2.5 bg-background border border-input rounded-xl text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20"
              aria-label="Filter by status"
            >
              <option value="all">All statuses</option>
              <option value="active">Active only</option>
              <option value="inactive">Inactive only</option>
            </select>
          </div>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setSchoolFilter("all");
                setStatusFilter("all");
              }}
              className="text-xs font-bold text-primary hover:underline"
            >
              Clear filters
            </button>
          )}
        </div>

        {/* Teacher roster */}
        {loading ? (
          <div className="space-y-2">
            {[1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="h-14 bg-card border border-border rounded-xl animate-pulse"
              />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="text-center py-14 border border-dashed border-border rounded-2xl bg-card/40">
            <AcademicCapIcon className="w-12 h-12 mx-auto text-muted-foreground/40 mb-3" />
            <p className="text-muted-foreground font-semibold">
              {hasActiveFilters
                ? "No teachers match these filters"
                : "No teachers registered yet"}
            </p>
            {hasActiveFilters ? (
              <button
                type="button"
                onClick={() => {
                  setSearch("");
                  setSchoolFilter("all");
                  setStatusFilter("all");
                }}
                className="mt-3 text-xs font-bold text-primary hover:underline"
              >
                Clear filters
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setEditingTeacher(null);
                  setShowInvite(true);
                }}
                className="mt-4 inline-flex items-center gap-2 px-4 py-2 bg-primary text-primary-foreground text-xs font-bold rounded-xl"
              >
                <PlusIcon className="w-4 h-4" /> Add first teacher
              </button>
            )}
          </div>
        ) : (
          <div className="border border-border rounded-2xl overflow-hidden bg-card shadow-sm">
            {/* Desktop table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full min-w-[760px] text-left border-collapse">
                <thead>
                  <tr className="bg-muted/70 border-b border-border">
                    <th className="px-4 py-2.5 text-[10px] font-black uppercase tracking-wider text-muted-foreground">
                      Teacher
                    </th>
                    <th className="px-4 py-2.5 text-[10px] font-black uppercase tracking-wider text-muted-foreground w-[220px]">
                      Schools
                    </th>
                    <th className="px-4 py-2.5 text-[10px] font-black uppercase tracking-wider text-muted-foreground w-[90px]">
                      Status
                    </th>
                    <th className="px-4 py-2.5 text-[10px] font-black uppercase tracking-wider text-muted-foreground text-right w-[200px]">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((t, idx) => {
                    const deploys = staffDeployment[t.id] ?? [];
                    const rowBg = idx % 2 === 0 ? "bg-card" : "bg-muted/20";
                    return (
                      <tr
                        key={t.id}
                        className={`${rowBg} border-b border-border/60 hover:bg-primary/5 transition-colors`}
                      >
                        <td className="px-4 py-3 align-middle">
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-9 h-9 rounded-lg bg-primary/15 text-primary flex items-center justify-center text-xs font-black shrink-0">
                              {(t.full_name ?? "?")
                                .split(" ")
                                .map((n: string) => n[0])
                                .join("")
                                .slice(0, 2)
                                .toUpperCase()}
                            </div>
                            <div className="min-w-0">
                              <p className="text-sm font-bold text-foreground truncate">
                                {t.full_name}
                              </p>
                              <p className="text-[11px] text-muted-foreground truncate">
                                {t.email}
                              </p>
                              {t.phone && (
                                <p className="text-[10px] text-muted-foreground/80">
                                  {t.phone}
                                </p>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3 align-middle">
                          <div className="flex flex-wrap gap-1.5">
                            {deploys.length > 0 ? (
                              deploys.map((a: any) => (
                                <span
                                  key={a.id}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-primary/10 border border-primary/20 text-[10px] font-bold text-primary max-w-[160px]"
                                >
                                  <BuildingOfficeIcon className="w-3 h-3 shrink-0" />
                                  <span className="truncate">
                                    {a.schools?.name ?? "Assigned"}
                                  </span>
                                </span>
                              ))
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/10 border border-amber-500/20 text-[10px] font-bold text-amber-600 dark:text-amber-400">
                                <ExclamationTriangleIcon className="w-3 h-3" />{" "}
                                Unassigned
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3 align-middle">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                              t.is_active
                                ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/25"
                                : "bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/25"
                            }`}
                          >
                            {t.is_active ? "Active" : "Inactive"}
                          </span>
                        </td>
                        <td className="px-4 py-3 align-middle">
                          <div className="flex items-center justify-end gap-1.5 relative">
                            <button
                              type="button"
                              onClick={() => startEdit(t)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-border bg-card hover:bg-muted text-xs font-bold text-foreground transition-colors"
                              title="Edit details & deployed schools"
                            >
                              <PencilSquareIcon className="w-3.5 h-3.5 text-primary" />
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => setSwapTarget(t)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 hover:bg-amber-500/20 text-xs font-bold text-amber-700 dark:text-amber-300 transition-colors"
                              title="Swap to another teacher, create replacement, or remove safely"
                            >
                              <ArrowsRightLeftIcon className="w-3.5 h-3.5" />
                              Swap / Remove
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setOpenMenuId((prev) =>
                                  prev === t.id ? null : t.id
                                )
                              }
                              className="p-1.5 rounded-lg border border-border bg-card hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
                              title="More actions"
                              aria-label={`More actions for ${t.full_name}`}
                            >
                              <EllipsisVerticalIcon className="w-4 h-4" />
                            </button>
                            {openMenuId === t.id && (
                              <>
                                <div
                                  className="fixed inset-0 z-30"
                                  onClick={() => setOpenMenuId(null)}
                                />
                                <div className="absolute right-0 top-9 z-40 w-48 rounded-xl border border-border bg-background shadow-xl py-1.5 text-left">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenMenuId(null);
                                      setResetTarget({
                                        id: t.id,
                                        name: t.full_name,
                                        email: t.email,
                                      });
                                      setResetPw(generateTempPassword());
                                      setResetDonePw(null);
                                      setResetCopied(false);
                                      setResetMsg(null);
                                    }}
                                    className="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold text-foreground hover:bg-muted transition-colors"
                                  >
                                    <KeyIcon className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                                    Reset Password
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenMenuId(null);
                                      toggleActive(t.id, t.is_active);
                                    }}
                                    disabled={toggling === t.id}
                                    className="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold text-foreground hover:bg-muted transition-colors disabled:opacity-50"
                                  >
                                    {t.is_active ? (
                                      <XMarkIcon className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                                    ) : (
                                      <CheckCircleIcon className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                                    )}
                                    {t.is_active ? "Deactivate Login" : "Activate Login"}
                                  </button>
                                  <Link
                                    href={`/dashboard/card-studio?mode=issuance&type=teacher&q=${encodeURIComponent(
                                      t.full_name || t.email || ""
                                    )}`}
                                    onClick={() => setOpenMenuId(null)}
                                    className="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold text-foreground hover:bg-muted transition-colors"
                                  >
                                    <ClipboardIcon className="w-3.5 h-3.5 text-primary" />
                                    Print Access Card
                                  </Link>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenMenuId(null);
                                      handlePromoteToAdmin(t);
                                    }}
                                    disabled={promoting === t.id}
                                    className="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold text-foreground hover:bg-muted transition-colors disabled:opacity-50"
                                  >
                                    <ShieldCheckIcon className="w-3.5 h-3.5 text-primary" />
                                    Promote to Admin
                                  </button>
                                </div>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile cards */}
            <div className="md:hidden divide-y divide-border">
              {filtered.map((t) => {
                const deploys = staffDeployment[t.id] ?? [];
                return (
                  <div key={t.id} className="p-3.5 space-y-3">
                    <div className="flex items-start gap-3">
                      <div className="w-10 h-10 rounded-lg bg-primary/15 text-primary flex items-center justify-center text-xs font-black shrink-0">
                        {(t.full_name ?? "?")
                          .split(" ")
                          .map((n: string) => n[0])
                          .join("")
                          .slice(0, 2)
                          .toUpperCase()}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-sm font-bold text-foreground leading-snug">
                            {t.full_name}
                          </p>
                          <span
                            className={`shrink-0 px-1.5 py-0.5 rounded text-[9px] font-bold border ${
                              t.is_active
                                ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/25"
                                : "bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/25"
                            }`}
                          >
                            {t.is_active ? "Active" : "Inactive"}
                          </span>
                        </div>
                        <p className="text-[11px] text-muted-foreground truncate mt-0.5">
                          {t.email}
                        </p>
                        {t.phone && (
                          <p className="text-[10px] text-muted-foreground/80 mt-0.5">
                            {t.phone}
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {deploys.length > 0 ? (
                        deploys.map((a: any) => (
                          <span
                            key={a.id}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-primary/10 border border-primary/20 text-[10px] font-bold text-primary"
                          >
                            <BuildingOfficeIcon className="w-3 h-3" />
                            {a.schools?.name ?? "Assigned"}
                          </span>
                        ))
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/10 border border-amber-500/20 text-[10px] font-bold text-amber-600 dark:text-amber-400">
                          Unassigned
                        </span>
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => startEdit(t)}
                        className="min-h-10 flex items-center justify-center gap-1.5 px-3 py-2 bg-primary text-primary-foreground rounded-xl text-xs font-bold"
                      >
                        <PencilSquareIcon className="w-3.5 h-3.5 shrink-0" /> Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setResetTarget({ id: t.id, name: t.full_name, email: t.email });
                          setResetPw(generateTempPassword());
                          setResetDonePw(null);
                          setResetCopied(false);
                          setResetMsg(null);
                        }}
                        className="min-h-10 flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-amber-500/35 bg-amber-500/10 text-amber-800 dark:text-amber-200 text-xs font-bold"
                      >
                        <KeyIcon className="w-3.5 h-3.5 shrink-0" /> Reset Password
                      </button>
                      <button
                        type="button"
                        onClick={() => setSwapTarget(t)}
                        className="min-h-10 flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-border bg-background text-foreground text-xs font-bold"
                      >
                        <ArrowsRightLeftIcon className="w-3.5 h-3.5 shrink-0" /> Swap / Remove
                      </button>
                      <Link
                        href={`/dashboard/card-studio?mode=issuance&type=teacher&q=${encodeURIComponent(
                          t.full_name || t.email || ""
                        )}`}
                        className="min-h-10 flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-border bg-background text-foreground text-xs font-bold"
                      >
                        <ClipboardIcon className="w-3.5 h-3.5 text-primary shrink-0" /> Access Card
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="px-3 py-2 border-t border-border bg-muted/40 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              {filtered.length} teacher{filtered.length === 1 ? "" : "s"} shown
            </div>
          </div>
        )}
      </div>

      {/* Reset Password Bottom Sheet / Modal */}
      {resetTarget && (
        <div className="mobile-native-dialog fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div
            className="absolute inset-0 bg-foreground/40 backdrop-blur-sm"
            onClick={() => {
              setResetTarget(null);
              setResetDonePw(null);
              setResetMsg(null);
            }}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Reset Teacher Password"
            className="relative w-full sm:max-w-md bg-card border border-border rounded-t-3xl sm:rounded-2xl shadow-2xl flex flex-col max-h-[90dvh] overflow-hidden"
          >
            {/* Mobile drag handle */}
            <div className="sm:hidden flex justify-center pt-2.5 pb-1 shrink-0">
              <div className="w-10 h-1 rounded-full bg-muted-foreground/30" />
            </div>

            <div className="flex items-center justify-between px-5 py-4 border-b border-border shrink-0">
              <div className="min-w-0">
                <h2 className="text-base font-black text-foreground">
                  Reset Password
                </h2>
                <p className="text-xs text-muted-foreground truncate mt-0.5">
                  {resetTarget.name}{resetTarget.email ? ` · ${resetTarget.email}` : ""}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close reset password modal"
                onClick={() => {
                  setResetTarget(null);
                  setResetDonePw(null);
                  setResetMsg(null);
                }}
                className="p-2 rounded-xl hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
              >
                <XMarkIcon className="w-5 h-5" />
              </button>
            </div>

            {resetDonePw ? (
              <div className="p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-4 overflow-y-auto">
                <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/25 px-4 py-3 text-xs font-bold text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
                  <CheckCircleIcon className="w-4 h-4 shrink-0" />
                  <span>Password updated for {resetTarget.name}!</span>
                </div>
                <div className="rounded-xl border border-border bg-muted/30 p-3.5 space-y-2 text-xs">
                  {resetTarget.email && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-muted-foreground font-semibold">Email</span>
                      <span className="font-mono font-bold text-foreground truncate">{resetTarget.email}</span>
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground font-semibold">New Password</span>
                    <span className="font-mono font-black text-foreground select-all">{resetDonePw}</span>
                  </div>
                </div>
                <div className="flex gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      const text = resetTarget.email
                        ? `Login for ${resetTarget.name}\nEmail: ${resetTarget.email}\nNew Password: ${resetDonePw}`
                        : `New Password for ${resetTarget.name}: ${resetDonePw}`;
                      void navigator.clipboard?.writeText(text);
                      setResetCopied(true);
                    }}
                    className="flex-1 min-h-11 inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-black transition-colors"
                  >
                    <ClipboardIcon className="w-4 h-4" />
                    {resetCopied ? "Copied Login Details!" : "Copy Login Details"}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setResetTarget(null);
                      setResetDonePw(null);
                      setResetMsg(null);
                    }}
                    className="min-h-11 px-4 rounded-xl border border-border bg-background hover:bg-muted text-foreground text-xs font-bold transition-colors"
                  >
                    Done
                  </button>
                </div>
              </div>
            ) : (
              <>
                <form id="reset-teacher-pw-form" onSubmit={handleResetPw} className="p-5 space-y-4 overflow-y-auto flex-1 min-h-0">
                  {resetMsg && (
                    <div
                      className={`rounded-xl px-4 py-3 text-xs font-semibold border ${
                        resetMsg.ok
                          ? "bg-emerald-500/10 border-emerald-500/20 text-emerald-700 dark:text-emerald-300"
                          : "bg-rose-500/10 border-rose-500/20 text-rose-600 dark:text-rose-400"
                      }`}
                    >
                      {resetMsg.text}
                    </div>
                  )}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor="reset-teacher-pw-input" className="text-xs font-bold text-muted-foreground">
                        New Password
                      </label>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setResetPw(generateTempPassword())}
                          className="text-[11px] font-black text-primary hover:underline"
                        >
                          Generate New
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowResetPw((v) => !v)}
                          className="text-[11px] font-bold text-muted-foreground hover:text-foreground"
                        >
                          {showResetPw ? "Hide" : "Show"}
                        </button>
                      </div>
                    </div>
                    <input
                      id="reset-teacher-pw-input"
                      type={showResetPw ? "text" : "password"}
                      required
                      minLength={8}
                      value={resetPw}
                      onChange={(e) => setResetPw(e.target.value)}
                      placeholder="Minimum 8 characters"
                      className="w-full min-h-11 px-3.5 py-2.5 bg-background border border-border rounded-xl text-sm font-mono font-bold text-foreground focus:outline-none focus:border-amber-500 transition-colors placeholder-muted-foreground"
                    />
                    <p className="text-[11px] text-muted-foreground">
                      {resetPw.length < 8
                        ? `Enter at least ${8 - resetPw.length} more character${8 - resetPw.length === 1 ? "" : "s"}.`
                        : "Ready to update — you can copy the login details on the next screen."}
                    </p>
                  </div>
                </form>
                <div className="flex gap-2.5 px-5 py-3.5 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-border bg-card shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setResetTarget(null);
                      setResetDonePw(null);
                      setResetMsg(null);
                    }}
                    className="flex-1 min-h-11 bg-background hover:bg-muted text-foreground text-xs font-bold rounded-xl border border-border transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    form="reset-teacher-pw-form"
                    disabled={resetting || resetPw.length < 8}
                    className="flex-1 min-h-11 flex items-center justify-center gap-2 bg-amber-800 hover:bg-amber-900 text-white text-xs font-black rounded-xl transition-colors disabled:opacity-50"
                  >
                    {resetting ? (
                      <ArrowPathIcon className="w-4 h-4 animate-spin" />
                    ) : (
                      <CheckCircleIcon className="w-4 h-4" />
                    )}
                    {resetting ? "Updating…" : "Set Password"}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ── Add / Edit Teacher Bottom Sheet / Modal (Pinned Header + Sticky App Footer) ── */}
      {showInvite && (
        <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div
            className="absolute inset-0 bg-foreground/40 backdrop-blur-sm"
            onClick={() => {
              setShowInvite(false);
              setEditingTeacher(null);
              setInviteErr("");
              setInviteOk("");
            }}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label={editingTeacher ? "Edit Teacher" : "Add Teacher"}
            className="relative w-full sm:max-w-lg bg-card border border-border rounded-t-3xl sm:rounded-2xl shadow-2xl flex flex-col max-h-[92dvh] overflow-hidden"
          >
            {/* Mobile drag handle */}
            <div className="sm:hidden flex justify-center pt-2.5 pb-1 shrink-0">
              <div className="w-10 h-1 rounded-full bg-muted-foreground/30" />
            </div>

            {/* Pinned Header */}
            <div className="flex items-center justify-between px-5 py-3.5 sm:py-4 border-b border-border flex-shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-primary/15 flex items-center justify-center shrink-0">
                  <AcademicCapIcon className="w-5 h-5 text-primary" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-base font-black text-foreground truncate">
                    {editingTeacher ? "Edit Teacher" : "Add Teacher"}
                  </h2>
                  <p className="text-[11px] text-muted-foreground truncate">
                    {editingTeacher
                      ? "Update profile and school assignment"
                      : "Create account and assign to schools"}
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close teacher modal"
                onClick={() => {
                  setShowInvite(false);
                  setEditingTeacher(null);
                  setInviteErr("");
                  setInviteOk("");
                }}
                className="p-2 rounded-xl hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
              >
                <XMarkIcon className="w-5 h-5" />
              </button>
            </div>

            {/* Scrollable Form Body */}
            <form
              id="teacher-invite-form"
              onSubmit={sendInvite}
              className="flex-1 min-h-0 overflow-y-auto overscroll-contain"
            >
              <div className="px-5 py-4 space-y-4">
                {inviteErr && (
                  <div className="flex items-start gap-2 bg-rose-500/10 border border-rose-500/20 rounded-xl px-3.5 py-2.5 text-rose-600 dark:text-rose-400 text-xs font-semibold">
                    <ExclamationTriangleIcon className="w-4 h-4 flex-shrink-0 mt-0.5" />
                    {inviteErr}
                  </div>
                )}
                {inviteOk && (
                  <div className="bg-emerald-500/10 border border-emerald-500/20 rounded-xl px-3.5 py-2.5 text-emerald-700 dark:text-emerald-300 text-xs font-semibold">
                    {inviteOk}
                  </div>
                )}

                {/* Personal Info */}
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-bold text-muted-foreground mb-1">
                      Full Name <span className="text-rose-600 dark:text-rose-400">*</span>
                    </label>
                    <input
                      name="full_name"
                      type="text"
                      required
                      placeholder="e.g. Adeola Johnson"
                      value={inviteForm.full_name}
                      onChange={(e) =>
                        setInviteForm((p) => ({
                          ...p,
                          full_name: e.target.value,
                        }))
                      }
                      className="w-full min-h-11 px-3.5 py-2.5 bg-background border border-border rounded-xl text-sm text-foreground focus:outline-none focus:border-primary transition-colors placeholder-muted-foreground"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-muted-foreground mb-1">
                        Email Address <span className="text-rose-600 dark:text-rose-400">*</span>
                      </label>
                      <input
                        name="email"
                        type="email"
                        required
                        placeholder="teacher@email.com"
                        value={inviteForm.email}
                        onChange={(e) =>
                          setInviteForm((p) => ({
                            ...p,
                            email: e.target.value,
                          }))
                        }
                        className="w-full min-h-11 px-3.5 py-2.5 bg-background border border-border rounded-xl text-sm text-foreground focus:outline-none focus:border-primary transition-colors placeholder-muted-foreground"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-muted-foreground mb-1">
                        Phone
                      </label>
                      <input
                        name="phone"
                        type="tel"
                        placeholder="+234 800 000 0000"
                        value={inviteForm.phone}
                        onChange={(e) =>
                          setInviteForm((p) => ({
                            ...p,
                            phone: e.target.value,
                          }))
                        }
                        className="w-full min-h-11 px-3.5 py-2.5 bg-background border border-border rounded-xl text-sm text-foreground focus:outline-none focus:border-primary transition-colors placeholder-muted-foreground"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-muted-foreground mb-1">
                        Subject / Specialisation
                      </label>
                      <input
                        name="subject"
                        type="text"
                        placeholder="e.g. Robotics, Python"
                        value={inviteForm.subject}
                        onChange={(e) =>
                          setInviteForm((p) => ({
                            ...p,
                            subject: e.target.value,
                          }))
                        }
                        className="w-full min-h-11 px-3.5 py-2.5 bg-background border border-border rounded-xl text-sm text-foreground focus:outline-none focus:border-primary transition-colors placeholder-muted-foreground"
                      />
                      <div className="flex flex-wrap gap-1 mt-1.5">
                        {["Coding & Python", "Robotics & IoT", "Scratch & Web", "Full STEM"].map((subj) => (
                          <button
                            key={subj}
                            type="button"
                            onClick={() => setInviteForm((p) => ({ ...p, subject: subj }))}
                            className={`px-2 py-0.5 rounded-md border text-[10px] font-bold transition-colors ${
                              inviteForm.subject === subj
                                ? "border-primary bg-primary/10 text-primary"
                                : "border-border bg-muted/40 text-muted-foreground hover:text-foreground"
                            }`}
                          >
                            {subj}
                          </button>
                        ))}
                      </div>
                    </div>
                    {!editingTeacher && (
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="text-xs font-bold text-muted-foreground">
                            Password
                          </label>
                          <button
                            type="button"
                            onClick={() =>
                              setInviteForm((p) => ({
                                ...p,
                                password: generateTempPassword(),
                              }))
                            }
                            className="text-[11px] font-black text-primary hover:underline"
                          >
                            Generate
                          </button>
                        </div>
                        <input
                          name="password"
                          type="text"
                          placeholder="Auto-generated if blank"
                          value={inviteForm.password}
                          onChange={(e) =>
                            setInviteForm((p) => ({
                              ...p,
                              password: e.target.value,
                            }))
                          }
                          className="w-full min-h-11 px-3.5 py-2.5 bg-background border border-border rounded-xl text-sm text-foreground font-mono focus:outline-none focus:border-primary transition-colors placeholder-muted-foreground"
                        />
                      </div>
                    )}
                  </div>
                </div>

                {/* School Assignment */}
                <div className="space-y-2 pt-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold text-muted-foreground">
                      Assign to Schools ({selectedSchools.length} selected) <span className="text-rose-600 dark:text-rose-400">*</span>
                    </p>
                    {selectedSchools.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setSelectedSchools([])}
                        className="text-[11px] font-bold text-muted-foreground hover:text-foreground underline"
                      >
                        Clear all
                      </button>
                    )}
                  </div>
                  {schools.length > 5 && (
                    <div className="relative">
                      <MagnifyingGlassIcon className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
                      <input
                        type="text"
                        aria-label="Filter schools to assign"
                        value={schoolSearch}
                        onChange={(e) => setSchoolSearch(e.target.value)}
                        placeholder="Filter schools by name…"
                        className="w-full pl-8 pr-3 py-2 bg-background border border-border rounded-xl text-xs text-foreground focus:outline-none focus:border-primary placeholder-muted-foreground"
                      />
                    </div>
                  )}
                  {schools.length === 0 ? (
                    <div className="px-4 py-5 bg-muted/30 border border-border rounded-xl text-center">
                      <BuildingOfficeIcon className="w-7 h-7 text-muted-foreground/30 mx-auto mb-1.5" />
                      <p className="text-muted-foreground text-xs">
                        No schools yet — create a school first.
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-1.5 max-h-48 overflow-y-auto pr-1">
                      {schools
                        .filter((s) =>
                          !schoolSearch.trim() ||
                          String(s.name || "").toLowerCase().includes(schoolSearch.trim().toLowerCase())
                        )
                        .map((s) => {
                        const checked = selectedSchools.includes(s.id);
                        return (
                          <label
                            key={s.id}
                            className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl cursor-pointer transition-all border ${
                              checked
                                ? "bg-primary/10 border-primary/35 text-foreground"
                                : "bg-background border-border text-muted-foreground hover:bg-muted/40"
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => {
                                if (e.target.checked)
                                  setSelectedSchools((p) => [...p, s.id]);
                                else
                                  setSelectedSchools((p) =>
                                    p.filter((id) => id !== s.id)
                                  );
                              }}
                              className="w-4 h-4 rounded border-border accent-primary shrink-0"
                            />
                            <span className="flex-1 min-w-0 text-sm font-semibold truncate">
                              {s.name}
                            </span>
                            {checked && (
                              <CheckCircleIcon className="w-4 h-4 text-primary shrink-0" />
                            )}
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </form>

            {/* Pinned Sticky App Footer — ALWAYS visible on mobile */}
            <div className="flex gap-2.5 px-5 py-3.5 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-border bg-card flex-shrink-0">
              <button
                type="button"
                onClick={() => {
                  setShowInvite(false);
                  setEditingTeacher(null);
                  setInviteErr("");
                  setInviteOk("");
                }}
                className="flex-1 min-h-11 bg-background hover:bg-muted text-foreground text-xs font-bold rounded-xl border border-border transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                form="teacher-invite-form"
                disabled={inviting}
                className="flex-1 min-h-11 flex items-center justify-center gap-2 bg-primary hover:opacity-95 text-primary-foreground text-xs font-black rounded-xl transition-all disabled:opacity-50 shadow-sm"
              >
                {inviting ? (
                  <>
                    <ArrowPathIcon className="w-4 h-4 animate-spin" /> Saving…
                  </>
                ) : (
                  <>
                    <CheckCircleIcon className="w-4 h-4" />{" "}
                    {editingTeacher ? "Update Teacher" : "Create Teacher"}
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
      {swapTarget && (
        <TeacherSwapModal
          teacher={{
            id: swapTarget.id,
            full_name: swapTarget.full_name || swapTarget.email || "Teacher",
            email: swapTarget.email || "",
            is_active: swapTarget.is_active,
          }}
          assignedSchoolNames={(staffDeployment[swapTarget.id] ?? [])
            .map((d: any) => d.schools?.name)
            .filter(Boolean)}
          otherTeachers={teachers
            .filter((t) => t.id !== swapTarget.id && t.is_active !== false)
            .map((t) => ({
              id: t.id,
              full_name: t.full_name || t.email || "Teacher",
              email: t.email || "",
              is_active: t.is_active,
            }))}
          onClose={() => setSwapTarget(null)}
          onComplete={(result) => {
            setSwapTarget(null);
            if (result.credentials) {
              setCredentials(result.credentials);
            }
            const summary = result.exchanged
              ? `Exchanged ${result.classesMoved} class(es) with ${result.replacementName}.`
              : result.replacementName
              ? `Handed ${result.classesMoved} class(es) to ${result.replacementName}.`
              : `Detached ${result.classesMoved} class(es) safely.`;
            toast.success(
              result.exchanged
                ? `2-way exchange complete. ${summary}`
                : result.outgoingAction === "remove"
                ? `Teacher deleted cleanly. ${summary}`
                : result.outgoingAction === "deactivate"
                ? `Teacher deactivated. ${summary}`
                : `Teacher swapped. ${summary}`
            );
            load();
          }}
        />
      )}
    </div>
  );
}

