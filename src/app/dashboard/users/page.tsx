// @refresh reset
'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { PeopleTabs } from '@/components/people/PeopleTabs';
import { useAuth } from '@/contexts/auth-context';
import { roleHasCapability } from '@/lib/auth/capabilities';
import {
    ShieldCheckIcon, MagnifyingGlassIcon, UserGroupIcon,
    AcademicCapIcon, BuildingOfficeIcon, UserIcon,
    ArrowPathIcon, EnvelopeIcon, PhoneIcon,
    PencilIcon, TrashIcon, XMarkIcon, CheckIcon, PlusIcon,
    BoltIcon, ExclamationTriangleIcon, KeyIcon, CheckCircleIcon,
    UserPlusIcon, ClipboardDocumentCheckIcon,
} from '@/lib/icons';
import { generateTempPassword } from '@/lib/utils/password';

type PortalUser = {
    id: string;
    full_name: string;
    email: string;
    role: string;
    phone?: string;
    is_active: boolean;
    created_at: string;
    school_id?: string;
};

const ROLES = ['admin', 'teacher', 'school', 'parent', 'student'];

export default function UsersPage() {
    const { profile, loading: authLoading } = useAuth();
    const canManageUsers = roleHasCapability(profile?.role, 'manage_users');
    const [users, setUsers] = useState<PortalUser[]>([]);
    const [userTotal, setUserTotal] = useState<number | null>(null);
    const [loading, setLoading] = useState(false);
    const [pageError, setPageError] = useState('');
    const [search, setSearch] = useState(useSearchParams().get('search') ?? '');
    const [roleFilter, setRoleFilter] = useState('all');

    // Edit modal state
    const [editing, setEditing] = useState<PortalUser | null>(null);
    const [editForm, setEditForm] = useState({ full_name: '', role: '', phone: '', is_active: true });
    const [saving, setSaving] = useState(false);
    const [editErr, setEditErr] = useState('');

    // Delete state
    const [deleting, setDeleting] = useState<string | null>(null);

    // Create user modal state
    const [showCreate, setShowCreate] = useState(false);
    const [createForm, setCreateForm] = useState({ email: '', password: '', fullName: '', role: '', school_id: '', class_id: '' });
    const [creating, setCreating] = useState(false);
    const [createErr, setCreateErr] = useState('');
    const [createSuccess, setCreateSuccess] = useState<{
        name: string;
        email: string;
        password: string | null;
    } | null>(null);
    const [createSchools, setCreateSchools] = useState<{ id: string; name: string }[]>([]);
    const [createClasses, setCreateClasses] = useState<{ id: string; name: string; school_id: string | null }[]>([]);
    const [createOptsLoading, setCreateOptsLoading] = useState(false);

    // Sync state
    const [syncing, setSyncing] = useState(false);
    const [syncResult, setSyncResult] = useState<any | null>(null);
    const [gapData, setGapData] = useState<any | null>(null);
    const [gapCount, setGapCount] = useState<number | null>(null);
    const [gapError, setGapError] = useState('');
    const [showConflicts, setShowConflicts] = useState(false);

    // Reset password state
    const [resetTarget, setResetTarget] = useState<{ id: string; name: string; email?: string } | null>(null);
    const [resetPw, setResetPw] = useState('');
    const [showResetPw, setShowResetPw] = useState(true);
    const [resetDonePw, setResetDonePw] = useState<string | null>(null);
    const [resetCopied, setResetCopied] = useState(false);
    const [resetting, setResetting] = useState(false);
    const [resetMsg, setResetMsg] = useState<{ ok: boolean; text: string } | null>(null);

    const handleResetPw = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!resetTarget || resetPw.length < 8) return;
        setResetting(true); setResetMsg(null);
        try {
            const res = await fetch('/api/auth/reset-password', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ userId: resetTarget.id, newPassword: resetPw }),
            });
            const json = await res.json();
            if (!res.ok) throw new Error(json.error ?? 'Failed');
            setResetDonePw(resetPw);
            setResetCopied(false);
            setResetMsg({ ok: true, text: `Password updated for ${resetTarget.name}. Copy and share it below.` });
        } catch (err: any) {
            setResetMsg({ ok: false, text: err.message });
        } finally {
            setResetting(false);
        }
    };

    const load = async () => {
        setLoading(true);
        setPageError('');
        try {
            const res = await fetch('/api/portal-users', { cache: 'no-store' });
            const json = await res.json();
            if (!res.ok) throw new Error(json.error || 'Failed to load users');
            setUsers(json.data ?? []);
            setUserTotal(typeof json.total === 'number' ? json.total : (json.data?.length ?? 0));
        } catch (error) {
            setUserTotal(null);
            setPageError(error instanceof Error ? error.message : 'Could not load user accounts.');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        if (authLoading || !canManageUsers) return;
        load(); checkGaps();
    }, [profile?.id, profile?.role, authLoading]); // eslint-disable-line

    useEffect(() => {
        if (!showCreate) return;
        let cancelled = false;
        (async () => {
            setCreateOptsLoading(true);
            try {
                const [schoolsRes, classesRes] = await Promise.all([
                    fetch('/api/schools', { cache: 'no-store' }),
                    fetch('/api/classes', { cache: 'no-store' }),
                ]);
                const schoolsJson = await schoolsRes.json();
                const classesJson = await classesRes.json();
                if (cancelled) return;
                setCreateSchools((schoolsJson.schools ?? schoolsJson.data ?? []).map((s: any) => ({ id: s.id, name: s.name })));
                setCreateClasses((classesJson.classes ?? classesJson.data ?? []).map((c: any) => ({
                    id: c.id,
                    name: c.name,
                    school_id: c.school_id ?? null,
                })));
            } catch {
                if (!cancelled) {
                    setCreateSchools([]);
                    setCreateClasses([]);
                    setCreateErr('Could not load school and class options. Close this form and try again.');
                }
            } finally {
                if (!cancelled) setCreateOptsLoading(false);
            }
        })();
        return () => { cancelled = true; };
    }, [showCreate]);

    const openEdit = (u: PortalUser) => {
        setEditing(u);
        setEditForm({ full_name: u.full_name, role: u.role, phone: u.phone ?? '', is_active: u.is_active });
        setEditErr('');
    };

    const saveEdit = async () => {
        if (!editing) return;
        setSaving(true);
        setEditErr('');
        try {
            const res = await fetch(`/api/portal-users/${editing.id}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ full_name: editForm.full_name, phone: editForm.phone, is_active: editForm.is_active }),
            });
            const json = await res.json();
            if (!res.ok) throw new Error(json.error || 'Update failed');
            setUsers(prev => prev.map(u => u.id === editing.id ? { ...u, ...editForm } : u));
            setEditing(null);
        } catch (e: any) {
            setEditErr(e.message);
        }
        setSaving(false);
    };

    const handleCreate = async () => {
        if (!createForm.email || !createForm.password || !createForm.fullName || !createForm.role) {
            setCreateErr('All fields are required — pick a role deliberately.');
            return;
        }
        if (createForm.role !== 'admin' && !createForm.school_id) {
            setCreateErr('Non-admin accounts require a school.');
            return;
        }
        setCreating(true);
        setCreateErr('');
        try {
            const res = await fetch('/api/auth/signup', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    email: createForm.email,
                    password: createForm.password,
                    fullName: createForm.fullName,
                    role: createForm.role,
                    school_id: createForm.school_id || null,
                    class_id: createForm.class_id || null,
                }),
            });
            const json = await res.json();
            if (!res.ok) throw new Error(json.error || 'Failed to create user');
            setCreateSuccess({
                name: createForm.fullName.trim(),
                email: createForm.email.trim().toLowerCase(),
                password: json.temporary_password_issued === false ? null : createForm.password,
            });
            setShowCreate(false);
            setCreateForm({ email: '', password: '', fullName: '', role: '', school_id: '', class_id: '' });
            await load(); // refresh list
        } catch (e: any) {
            setCreateErr(e.message);
        }
        setCreating(false);
    };

    const checkGaps = async () => {
        setGapError('');
        try {
            const res = await fetch('/api/admin/sync-users', { cache: 'no-store' });
            const json = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(json.error || 'Account consistency check failed.');
            const total = Object.values((json.gaps ?? {}) as Record<string, number>).reduce((a, b) => a + b, 0);
            setGapCount(total);
            setGapData(json.details);
        } catch (error) {
            setGapCount(null);
            setGapData(null);
            setGapError(error instanceof Error ? error.message : 'Account consistency check failed.');
        }
    };

    const handleSync = async () => {
        if (!confirm('This will create auth accounts for approved students and fix all user inconsistencies. Continue?')) return;
        setSyncing(true);
        setSyncResult(null);
        try {
            const res = await fetch('/api/admin/sync-users', { method: 'POST' });
            const json = await res.json();
            if (!res.ok) throw new Error(json.error || 'Account reconciliation failed');
            setSyncResult(json);
            await load();
            await checkGaps();
        } catch (e: any) {
            setSyncResult({ error: e.message });
        }
        setSyncing(false);
    };

    const handleRemoveOrphans = async () => {
        const typed = window.prompt(
            'Permanently remove only unused student portal rows with no matching Auth account. Accounts with scores/reports and all staff, school, or parent records will be skipped for manual review.\n\nType DELETE ORPHANS to confirm:',
        );
        if (typed !== 'DELETE ORPHANS') return;
        setSyncing(true);
        try {
            const res = await fetch('/api/admin/sync-users', { method: 'DELETE' });
            const json = await res.json();
            if (!res.ok) throw new Error(json.error || 'Could not remove orphan accounts');
            await load();
            await checkGaps();
            setSyncResult({
                success: json.success !== false,
                partial: json.partial === true,
                summary: { orphans_deleted: json.deleted, skipped: json.skipped },
                credentials: [],
                errors: json.skipped_list ?? [],
            });
        } catch (e: any) {
            setSyncResult({ error: e.message });
        }
        setSyncing(false);
    };

    const handleDelete = async (u: { id: string, full_name?: string, name?: string, email?: string }) => {
        const name = u.full_name || u.name || u.email || 'this user';
        if (!confirm(`Archive "${name}"? Sign-in will be disabled while scores, reports, payments, and audit history remain preserved.`)) return;
        setDeleting(u.id);
        try {
            const res = await fetch(`/api/portal-users/${u.id}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ is_active: false, is_deleted: true }),
            });
            const json = await res.json();
            if (!res.ok) throw new Error(json.error || 'Archive failed');
            setUsers(prev => prev.filter(x => x.id !== u.id));
            await checkGaps();
        } catch (e: any) {
            alert(e.message);
        }
        setDeleting(null);
    };

    const filtered = users.filter(u => {
        const matchesSearch =
            (u.full_name ?? '').toLowerCase().includes(search.toLowerCase()) ||
            (u.email ?? '').toLowerCase().includes(search.toLowerCase());
        const matchesRole = roleFilter === 'all' || u.role === roleFilter;
        return matchesSearch && matchesRole;
    });

    const roleFilters = [
        { id: 'all', label: 'All Users', icon: UserGroupIcon },
        { id: 'admin', label: 'Admins', icon: ShieldCheckIcon },
        { id: 'teacher', label: 'Teachers', icon: AcademicCapIcon },
        { id: 'school', label: 'Partners', icon: BuildingOfficeIcon },
        { id: 'parent', label: 'Parents', icon: UserGroupIcon },
        { id: 'student', label: 'Students', icon: UserIcon },
    ];

    const roleBadge = (role: string) => {
        const map: Record<string, string> = {
            admin: 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20',
            teacher: 'bg-primary/10 text-primary border-primary/20',
            school: 'bg-primary/10 text-primary border-primary/20',
            parent: 'bg-violet-500/10 text-violet-700 dark:text-violet-300 border-violet-500/20',
            student: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20',
        };
        return map[role] ?? 'bg-card shadow-sm text-muted-foreground border-border';
    };

    const avatarGrad = (role: string) => {
        const map: Record<string, string> = {
            admin: 'from-rose-600 to-rose-400',
            teacher: 'from-primary to-primary',
            school: 'from-sky-600 to-sky-400',
            parent: 'from-violet-600 to-violet-400',
            student: 'from-emerald-600 to-emerald-400',
        };
        return map[role] ?? 'from-muted to-background';
    };

    if (authLoading || !profile) return (
        <div className="min-h-screen flex items-center justify-center bg-background mobile-page-root">
            <div className="w-10 h-10 border-4 border-primary border-t-transparent rounded-full animate-spin" />
        </div>
    );

    if (!canManageUsers) {
        return (
            <div className="min-h-screen flex items-center justify-center bg-background mobile-page-root">
                <p className="text-muted-foreground">Only admins can access this page.</p>
            </div>
        );
    }

    return (
        <div className="min-h-screen bg-background text-foreground mobile-page-root">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5">
                <PeopleTabs />

                {/* Compact Modern Header Bar */}
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div>
                        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight flex items-center gap-2.5">
                            <ShieldCheckIcon className="w-7 h-7 text-primary shrink-0" />
                            Users
                        </h1>
                        <p className="text-muted-foreground text-xs sm:text-sm mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span>{(userTotal ?? users.length).toLocaleString()} accounts</span>
                            {filtered.length !== users.length && (
                                <>
                                    <span>·</span>
                                    <span className="text-foreground font-semibold">showing {filtered.length}</span>
                                </>
                            )}
                            {gapCount !== null && gapCount > 0 && (
                                <>
                                    <span>·</span>
                                    <button
                                        type="button"
                                        onClick={() => setShowConflicts(!showConflicts)}
                                        className="text-amber-600 dark:text-amber-400 font-semibold underline decoration-amber-500/40 underline-offset-2"
                                    >
                                        {gapCount} conflicts found
                                    </button>
                                </>
                            )}
                        </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        <button
                            type="button"
                            onClick={() => {
                                setCreateForm(previous => ({
                                    ...previous,
                                    password: previous.password || generateTempPassword(),
                                }));
                                setShowCreate(true);
                                setCreateErr('');
                            }}
                            className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-primary hover:bg-primary/90 text-primary-foreground text-xs sm:text-sm font-bold rounded-xl transition-colors shadow-sm min-h-[42px]"
                        >
                            <PlusIcon className="w-4 h-4" /> Create User
                        </button>
                        <button
                            type="button"
                            onClick={handleSync}
                            disabled={syncing}
                            className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 text-xs font-bold rounded-xl transition-colors disabled:opacity-50 min-h-[42px] ${gapCount ? 'bg-amber-500/15 border border-amber-500/35 text-amber-700 dark:text-amber-300 hover:bg-amber-500/25' : 'bg-card border border-border text-foreground hover:bg-muted'}`}
                        >
                            {syncing ? <ArrowPathIcon className="w-4 h-4 animate-spin" /> : <BoltIcon className="w-4 h-4" />}
                            {syncing ? 'Syncing…' : gapCount ? `Sync (${gapCount})` : 'Sync'}
                        </button>
                        <button
                            type="button"
                            onClick={handleRemoveOrphans}
                            disabled={syncing}
                            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 text-xs font-bold rounded-xl transition-colors disabled:opacity-50 bg-rose-500/10 border border-rose-500/25 text-rose-700 dark:text-rose-300 hover:bg-rose-500/20 min-h-[42px]"
                            title="Permanently remove unused student rows only; protected and ownership records are skipped"
                        >
                            <TrashIcon className="w-4 h-4" />
                            Purge Orphans
                        </button>
                        <button
                            type="button"
                            onClick={load}
                            className="inline-flex items-center gap-1.5 px-3 py-2.5 bg-card hover:bg-muted border border-border rounded-xl text-xs font-bold text-muted-foreground hover:text-foreground transition-colors min-h-[42px]"
                            title="Refresh"
                        >
                            <ArrowPathIcon className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
                            <span className="hidden sm:inline">Refresh</span>
                        </button>
                    </div>
                </div>

                {pageError && (
                    <div className="flex flex-col gap-3 rounded-2xl border border-rose-500/25 bg-rose-500/10 p-4 sm:flex-row sm:items-center sm:justify-between">
                        <div className="flex items-start gap-3">
                            <ExclamationTriangleIcon className="mt-0.5 h-5 w-5 flex-shrink-0 text-rose-600 dark:text-rose-400" />
                            <div>
                                <p className="text-sm font-bold text-foreground">User accounts could not be loaded</p>
                                <p className="mt-1 text-xs text-muted-foreground">{pageError}</p>
                            </div>
                        </div>
                        <button onClick={() => void load()} className="rounded-xl border border-rose-500/30 px-4 py-2 text-xs font-bold text-rose-600 dark:text-rose-400">
                            Try again
                        </button>
                    </div>
                )}

                {gapError && !pageError && (
                    <div className="flex flex-col gap-3 rounded-2xl border border-amber-500/25 bg-amber-500/10 p-4 sm:flex-row sm:items-center sm:justify-between" role="alert">
                        <div>
                            <p className="text-sm font-bold text-foreground">Account health could not be checked</p>
                            <p className="mt-1 text-xs text-muted-foreground">{gapError} No accounts were changed.</p>
                        </div>
                        <button onClick={() => void checkGaps()} className="rounded-xl border border-amber-500/30 px-4 py-2 text-xs font-bold text-amber-700 dark:text-amber-300">
                            Check again
                        </button>
                    </div>
                )}

                {createSuccess && (
                    <div className="flex flex-col gap-4 rounded-2xl border border-emerald-500/25 bg-emerald-500/10 p-4 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                            <p className="text-sm font-bold text-foreground">Account ready for {createSuccess.name}</p>
                            <p className="mt-1 text-xs text-muted-foreground">{createSuccess.email}</p>
                            <p className="mt-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                                {createSuccess.password
                                    ? `Temporary password: ${createSuccess.password}`
                                    : 'An existing authentication identity was linked; its password was not changed.'}
                            </p>
                        </div>
                        <div className="flex items-center gap-2">
                            {createSuccess.password && (
                                <button
                                    onClick={() => void navigator.clipboard.writeText(`${createSuccess.email}\n${createSuccess.password}`)}
                                    className="rounded-xl bg-emerald-700 px-4 py-2.5 text-xs font-bold text-white"
                                >
                                    Copy credentials
                                </button>
                            )}
                            <button onClick={() => setCreateSuccess(null)} className="rounded-xl border border-border px-3 py-2.5 text-xs font-bold text-muted-foreground">
                                Dismiss
                            </button>
                        </div>
                    </div>
                )}

                {/* Conflict Details Panel */}
                {showConflicts && gapData && (
                    <div className="bg-amber-600/10 border border-amber-500/20 rounded-xl p-6 mb-8 animate-in fade-in slide-in-from-top-4 duration-500">
                        <div className="flex items-center justify-between mb-6">
                            <div>
                                <h3 className="text-amber-600 dark:text-amber-400 font-black text-lg flex items-center gap-2 italic uppercase">
                                    <BoltIcon className="w-5 h-5 text-amber-600 dark:text-amber-400" /> Conflict Audit
                                </h3>
                                <p className="text-muted-foreground text-xs mt-1">Repair safe gaps automatically. Identity-ID conflicts remain visible for evidence-aware review; records are never deleted merely because an authentication repair failed.</p>
                            </div>
                            <button onClick={() => setShowConflicts(false)} className="text-muted-foreground hover:text-foreground">
                                <XMarkIcon className="w-5 h-5" />
                            </button>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            {/* Ghost Accounts (Auth without Portal) */}
                            {gapData.auth_without_portal?.length > 0 && (
                                <div className="bg-card shadow-sm rounded-xl p-4 border border-border">
                                    <h4 className="text-[10px] font-black uppercase tracking-[0.2em] text-muted-foreground mb-3 ml-1">Ghost Accounts (Auth-Only)</h4>
                                    <div className="space-y-2">
                                        {gapData.auth_without_portal.map((u: any) => (
                                            <div key={u.id} className="flex items-center justify-between p-3 bg-card shadow-sm rounded-xl border border-border hover:border-amber-500/30 transition-all group">
                                                <div className="min-w-0">
                                                    <p className="text-xs font-bold text-foreground truncate">{u.email}</p>
                                                    <p className="text-[9px] text-muted-foreground font-mono truncate">{u.id}</p>
                                                </div>
                                                <button
                                                    onClick={handleSync}
                                                    disabled={syncing}
                                                    className="p-1 px-3 text-[10px] font-black bg-amber-500/20 text-amber-700 dark:text-amber-300 rounded-xl hover:bg-amber-500/30 transition-all disabled:opacity-50"
                                                >
                                                    REPAIR
                                                </button>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {/* Portal ID Mismatches */}
                            {gapData.id_mismatches?.length > 0 && (
                                <div className="bg-card shadow-sm rounded-xl p-4 border border-border">
                                    <h4 className="text-[10px] font-black uppercase tracking-[0.2em] text-muted-foreground mb-3 ml-1">ID Mismatches</h4>
                                    <div className="space-y-2">
                                        {gapData.id_mismatches.map((u: any) => (
                                            <div key={u.id} className="flex items-center justify-between p-3 bg-card shadow-sm rounded-xl border border-border hover:border-amber-500/30 transition-all group">
                                                <div className="min-w-0">
                                                    <p className="text-xs font-bold text-foreground truncate">{u.name || u.email}</p>
                                                    <p className="text-[9px] text-amber-600/60 dark:text-amber-400/60 font-mono truncate">ID: {u.id}</p>
                                                </div>
                                                <button
                                                    onClick={() => handleDelete(u)}
                                                    className="p-1 px-3 text-[10px] font-black bg-rose-600/20 text-rose-600 dark:text-rose-400 rounded-xl hover:bg-rose-600 hover:text-foreground transition-all opacity-0 group-hover:opacity-100"
                                                >
                                                    ARCHIVE FOR REVIEW
                                                </button>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {/* Portal Needing Auth */}
                            {gapData.portal_needing_auth?.length > 0 && (
                                <div className="bg-card shadow-sm rounded-xl p-4 border border-border col-span-full">
                                    <h4 className="text-[10px] font-black uppercase tracking-[0.2em] text-muted-foreground mb-3 ml-1">Orphaned Profiles (Portal-Only)</h4>
                                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                                        {gapData.portal_needing_auth.map((u: any) => (
                                            <div key={u.id} className="flex items-center justify-between p-3 bg-card shadow-sm rounded-xl border border-border hover:border-amber-500/30 transition-all group">
                                                <div className="min-w-0">
                                                    <p className="text-xs font-bold text-foreground truncate">{u.name || u.email}</p>
                                                    <p className="text-[9px] text-muted-foreground uppercase font-black">{u.role}</p>
                                                </div>
                                                <button
                                                    onClick={() => handleDelete(u)}
                                                    className="p-1 px-3 text-[10px] font-black bg-rose-600/20 text-rose-600 dark:text-rose-400 rounded-xl hover:bg-rose-600 hover:text-foreground transition-all opacity-0 group-hover:opacity-100"
                                                >
                                                    ARCHIVE FOR REVIEW
                                                </button>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </div>

                        <div className="mt-6 pt-4 border-t border-amber-500/20 flex items-center justify-between">
                            <p className="text-[10px] text-amber-600/60 dark:text-amber-400/60 font-bold uppercase tracking-widest">Archive questionable portal profiles; use auto-repair for safe structural gaps.</p>
                            <button onClick={handleSync} className="text-[11px] font-black text-amber-600 dark:text-amber-400 hover:text-amber-600 dark:hover:text-amber-400 underline underline-offset-4 decoration-2">RUN AUTO-REPAIR →</button>
                        </div>
                    </div>
                )}

                {/* Filters */}
                <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                    <div className="md:col-span-2 relative">
                        <MagnifyingGlassIcon className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                        <input aria-label="Search users"
                            value={search}
                            onChange={e => setSearch(e.target.value)}
                            placeholder="Search by name or email..."
                            className="w-full pl-10 pr-4 py-3 bg-card shadow-sm border border-border rounded-xl text-sm text-foreground focus:outline-none focus:border-primary transition-colors placeholder-muted-foreground"
                        />
                    </div>
                    <div className="md:col-span-2 flex gap-2 overflow-x-auto pb-1 no-scrollbar">
                        {roleFilters.map(r => (
                            <button
                                key={r.id}
                                onClick={() => setRoleFilter(r.id)}
                                className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap border transition-all
                                    ${roleFilter === r.id
                                        ? 'bg-primary text-primary-foreground border-primary shadow-lg shadow-primary/20'
                                        : 'bg-card shadow-sm text-muted-foreground border-border hover:border-border hover:text-foreground'}`}
                            >
                                <r.icon className="w-4 h-4" />
                                {r.label}
                            </button>
                        ))}
                    </div>
                </div>

                {/* List */}
                <div className="bg-card shadow-sm border border-border rounded-xl overflow-hidden">
                    {loading ? (
                        <div className="p-12 flex flex-col items-center justify-center gap-3">
                            <div className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin" />
                            <p className="text-muted-foreground text-xs font-bold uppercase tracking-widest">Loading Users...</p>
                        </div>
                    ) : filtered.length === 0 ? (
                        <div className="p-12 text-center">
                            <UserGroupIcon className="w-12 h-12 mx-auto text-muted-foreground mb-3" />
                            <p className="text-muted-foreground">No users found matching your filters.</p>
                        </div>
                    ) : (
                        <div className="divide-y divide-white/5">
                            {filtered.map(u => (
                                <div key={u.id} className="p-5 hover:bg-white/[0.02] transition-colors group">
                                    <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                                        <div className="flex items-center gap-4 flex-1 min-w-0">
                                            <div className={`w-12 h-12 rounded-xl bg-gradient-to-br flex items-center justify-center text-sm font-black text-foreground flex-shrink-0 shadow-lg ${avatarGrad(u.role)}`}>
                                                {(u.full_name ?? '?')[0].toUpperCase()}
                                            </div>
                                            <div className="flex-1 min-w-0">
                                                <div className="flex items-center gap-2 mb-0.5 flex-wrap">
                                                    <p className="font-bold text-foreground truncate">{u.full_name}</p>
                                                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-widest border ${roleBadge(u.role)}`}>
                                                        {u.role}
                                                    </span>
                                                    {!u.is_active && (
                                                        <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-widest bg-gray-500/10 text-muted-foreground/70 border border-gray-500/20">
                                                            Inactive
                                                        </span>
                                                    )}
                                                </div>
                                                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                                                    <span className="flex items-center gap-1 truncate max-w-[200px] sm:max-w-none"><EnvelopeIcon className="w-3.5 h-3.5 flex-shrink-0" />{u.email}</span>
                                                    {u.phone && <span className="flex items-center gap-1"><PhoneIcon className="w-3.5 h-3.5" />{u.phone}</span>}
                                                    <span className="hidden sm:inline">Joined {new Date(u.created_at).toLocaleDateString()}</span>
                                                </div>
                                            </div>
                                        </div>

                                        {/* Always-visible, labeled action buttons (mobile & desktop) */}
                                        <div className="flex flex-wrap items-center gap-2 mt-2 sm:mt-0 w-full sm:w-auto pt-2.5 sm:pt-0 border-t sm:border-t-0 border-border">
                                            {u.role === 'teacher' && (
                                                <Link
                                                    href="/dashboard/teachers"
                                                    className="inline-flex items-center gap-1.5 px-3 py-2 bg-primary/10 hover:bg-primary/20 text-primary text-xs font-bold rounded-xl border border-primary/20 transition-colors min-h-[38px]"
                                                >
                                                    <BuildingOfficeIcon className="w-3.5 h-3.5" />
                                                    Manage Teacher
                                                </Link>
                                            )}
                                            <button
                                                type="button"
                                                onClick={() => openEdit(u)}
                                                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-background hover:bg-muted text-foreground text-xs font-bold border border-border transition-colors min-h-[38px]"
                                            >
                                                <PencilIcon className="w-3.5 h-3.5 text-primary" />
                                                Edit
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => { setResetTarget({ id: u.id, name: u.full_name, email: u.email }); setResetPw(generateTempPassword()); setResetDonePw(null); setResetCopied(false); setResetMsg(null); }}
                                                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 text-amber-700 dark:text-amber-300 text-xs font-bold border border-amber-500/25 transition-colors min-h-[38px]"
                                            >
                                                <KeyIcon className="w-3.5 h-3.5" />
                                                Password
                                            </button>
                                            {u.id !== profile?.id && (
                                                <button
                                                    type="button"
                                                    onClick={() => handleDelete(u)}
                                                    disabled={deleting === u.id}
                                                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-700 dark:text-rose-300 text-xs font-bold border border-rose-500/25 transition-colors disabled:opacity-40 min-h-[38px]"
                                                    title="Archive account and preserve its records"
                                                >
                                                    {deleting === u.id
                                                        ? <ArrowPathIcon className="w-3.5 h-3.5 animate-spin" />
                                                        : <TrashIcon className="w-3.5 h-3.5" />}
                                                    Archive
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            </div>

            {/* ── Sync Result Modal ── */}
            {syncResult && (
                <div className="mobile-native-dialog fixed inset-0 z-50 flex items-center justify-center p-4 bg-foreground/35 backdrop-blur-sm">
                    <div role="dialog" aria-modal="true" className="bg-background border border-border rounded-xl w-full max-w-lg shadow-2xl max-h-[80vh] flex flex-col">
                        <div className="flex items-center justify-between p-6 border-b border-border flex-shrink-0">
                            <div className="flex items-center gap-3">
                                <BoltIcon className="w-5 h-5 text-amber-600 dark:text-amber-400" />
                                <h2 className="text-lg font-extrabold text-foreground">
                                    {syncResult.partial ? 'Sync Partially Complete' : 'Sync Complete'}
                                </h2>
                            </div>
                            <button onClick={() => setSyncResult(null)} className="p-2 rounded-xl hover:bg-muted text-muted-foreground hover:text-foreground transition-all">
                                <XMarkIcon className="w-5 h-5" />
                            </button>
                        </div>
                        <div className="p-6 overflow-y-auto space-y-4">
                            {syncResult.error ? (
                                <div className="flex items-center gap-3 bg-rose-500/10 border border-rose-500/20 rounded-xl p-4">
                                    <ExclamationTriangleIcon className="w-5 h-5 text-rose-600 dark:text-rose-400 flex-shrink-0" />
                                    <p className="text-rose-600 dark:text-rose-400 text-sm">{syncResult.error}</p>
                                </div>
                            ) : (
                                <>
                                    {syncResult.partial && (
                                        <div className="flex items-start gap-3 bg-amber-500/10 border border-amber-500/25 rounded-xl p-4">
                                            <ExclamationTriangleIcon className="w-5 h-5 text-amber-600 dark:text-amber-400 flex-shrink-0" />
                                            <p className="text-amber-700 dark:text-amber-300 text-sm">Some records were repaired, but the items listed below still need attention.</p>
                                        </div>
                                    )}
                                    <div className="grid grid-cols-2 gap-3">
                                        {(syncResult.summary?.orphans_deleted !== undefined ? [
                                            { label: 'Orphans Deleted', value: syncResult.summary?.orphans_deleted ?? 0, color: 'text-rose-600 dark:text-rose-400' },
                                            { label: 'Skipped (has data)', value: syncResult.summary?.skipped ?? 0, color: 'text-muted-foreground' },
                                        ] : [
                                            { label: 'Students Fixed', value: syncResult.summary?.students_fixed ?? 0, color: 'text-emerald-600 dark:text-emerald-400' },
                                            { label: 'Schools Fixed', value: syncResult.summary?.schools_fixed ?? 0, color: 'text-amber-600 dark:text-amber-400' },
                                            { label: 'Auth Created (injected)', value: syncResult.summary?.portal_auth_created ?? 0, color: 'text-cyan-600 dark:text-cyan-400' },
                                            { label: 'Portal Rows Created', value: syncResult.summary?.portal_rows_created ?? 0, color: 'text-primary' },
                                            { label: 'ID Mismatches Fixed', value: syncResult.summary?.id_mismatches_fixed ?? 0, color: 'text-primary' },
                                        ]).map(s => (
                                            <div key={s.label} className="bg-card shadow-sm border border-border rounded-xl p-3 text-center">
                                                <p className={`text-2xl font-black ${s.color}`}>{s.value}</p>
                                                <p className="text-[10px] text-muted-foreground mt-0.5">{s.label}</p>
                                            </div>
                                        ))}
                                    </div>

                                    {syncResult.credentials?.length > 0 && (
                                        <div>
                                            <p className="text-xs font-bold text-muted-foreground uppercase tracking-widest mb-2">New Credentials — share with each user</p>
                                            <div className="space-y-2 max-h-48 overflow-y-auto">
                                                {syncResult.credentials.map((c: any, i: number) => (
                                                    <div key={i} className="bg-card shadow-sm border border-border rounded-xl p-3 font-mono text-xs">
                                                        <p className="text-foreground font-bold">{c.name}</p>
                                                        <p className="text-muted-foreground mt-0.5">{c.email}</p>
                                                        <p className="text-emerald-600 dark:text-emerald-400 font-bold mt-0.5">pw: {c.password}</p>
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    )}

                                    {syncResult.errors?.length > 0 && (
                                        <div>
                                            <p className="text-xs font-bold text-rose-600/60 dark:text-rose-400/60 uppercase tracking-widest mb-2">Errors ({syncResult.errors.length})</p>
                                            <div className="space-y-1 text-xs text-rose-600/80 dark:text-rose-400/80 bg-rose-500/5 border border-rose-500/20 rounded-xl p-3">
                                                {syncResult.errors.map((e: string, i: number) => <p key={i}>• {e}</p>)}
                                            </div>
                                        </div>
                                    )}
                                </>
                            )}
                        </div>
                        <div className="p-4 border-t border-border flex-shrink-0">
                            <button onClick={() => setSyncResult(null)} className="w-full py-2.5 bg-primary hover:bg-primary text-primary-foreground font-bold rounded-xl text-sm transition-all">
                                Done
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* ── Create User Bottom Sheet / Modal (Pinned Header + Sticky App Footer) ── */}
            {showCreate && (
                <div className="mobile-native-dialog fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-foreground/40 backdrop-blur-sm">
                    <div role="dialog" aria-modal="true" aria-label="Create User" className="bg-card border border-border rounded-t-3xl sm:rounded-2xl w-full sm:max-w-md shadow-2xl flex flex-col max-h-[92dvh] overflow-hidden">
                        <div className="sm:hidden flex justify-center pt-2.5 pb-1 shrink-0">
                            <div className="w-10 h-1 rounded-full bg-muted-foreground/30" />
                        </div>
                        <div className="flex items-center justify-between px-5 py-3.5 sm:py-4 border-b border-border shrink-0">
                            <h2 className="text-base font-black text-foreground">Create User</h2>
                            <button type="button" aria-label="Close create user modal" onClick={() => setShowCreate(false)} className="p-2 rounded-xl hover:bg-muted text-muted-foreground hover:text-foreground transition-all">
                                <XMarkIcon className="w-5 h-5" />
                            </button>
                        </div>
                        <div className="p-5 space-y-4 overflow-y-auto flex-1 min-h-0 overscroll-contain">
                            <div>
                                <label className="block text-xs font-bold text-muted-foreground mb-1">Full Name</label>
                                <input value={createForm.fullName} onChange={e => setCreateForm(p => ({ ...p, fullName: e.target.value }))}
                                    placeholder="e.g. Amaka Osei"
                                    className="w-full min-h-11 px-3.5 py-2.5 bg-background border border-border rounded-xl text-sm text-foreground focus:outline-none focus:border-primary transition-colors placeholder-muted-foreground" />
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-muted-foreground mb-1">Email</label>
                                <input type="email" value={createForm.email} onChange={e => setCreateForm(p => ({ ...p, email: e.target.value }))}
                                    placeholder="user@example.com"
                                    className="w-full min-h-11 px-3.5 py-2.5 bg-background border border-border rounded-xl text-sm text-foreground focus:outline-none focus:border-primary transition-colors placeholder-muted-foreground" />
                            </div>
                            <div>
                                <div className="mb-1 flex items-center justify-between gap-3">
                                    <label className="block text-xs font-bold text-muted-foreground">Temporary Password</label>
                                    <button
                                        type="button"
                                        onClick={() => setCreateForm(previous => ({ ...previous, password: generateTempPassword() }))}
                                        className="text-[11px] font-black text-primary hover:underline"
                                    >
                                        Generate
                                    </button>
                                </div>
                                <input type="text" autoComplete="off" value={createForm.password} onChange={e => setCreateForm(p => ({ ...p, password: e.target.value }))}
                                    placeholder="At least 8 characters"
                                    className="w-full min-h-11 px-3.5 py-2.5 bg-background border border-border rounded-xl font-mono text-sm text-foreground focus:outline-none focus:border-primary transition-colors placeholder-muted-foreground" />
                                <p className="mt-1 text-[11px] text-muted-foreground">Shown once after creation so it can be shared securely.</p>
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-muted-foreground mb-1">Role</label>
                                <select value={createForm.role} onChange={e => setCreateForm(p => ({ ...p, role: e.target.value, school_id: '', class_id: '' }))}
                                    className="w-full min-h-11 px-3.5 py-2.5 bg-background border border-border rounded-xl text-sm text-foreground focus:outline-none focus:border-primary transition-colors cursor-pointer">
                                    <option value="" className="bg-background">Select role…</option>
                                    {ROLES.map(r => <option key={r} value={r} className="bg-background">{r.charAt(0).toUpperCase() + r.slice(1)}</option>)}
                                </select>
                                {createForm.role && createForm.role !== 'admin' && (
                                  <p className="mt-1.5 text-[11px] text-amber-700 dark:text-amber-300">
                                    Non-admin accounts need a school. Students get an auto class if none is selected.
                                  </p>
                                )}
                            </div>
                            {createForm.role && createForm.role !== 'admin' && (
                              <div>
                                <label className="block text-xs font-bold text-muted-foreground mb-1">School *</label>
                                <select
                                  value={createForm.school_id}
                                  onChange={e => setCreateForm(p => ({ ...p, school_id: e.target.value, class_id: '' }))}
                                  disabled={createOptsLoading}
                                  className="w-full min-h-11 px-3.5 py-2.5 bg-background border border-border rounded-xl text-sm text-foreground focus:outline-none focus:border-primary transition-colors cursor-pointer"
                                >
                                  <option value="">{createOptsLoading ? 'Loading schools…' : 'Select school'}</option>
                                  {createSchools.map(s => (
                                    <option key={s.id} value={s.id}>{s.name}</option>
                                  ))}
                                </select>
                              </div>
                            )}
                            {createForm.role === 'student' && createForm.school_id && (
                              <div>
                                <label className="block text-xs font-bold text-muted-foreground mb-1">Class (optional)</label>
                                <select
                                  value={createForm.class_id}
                                  onChange={e => setCreateForm(p => ({ ...p, class_id: e.target.value }))}
                                  className="w-full min-h-11 px-3.5 py-2.5 bg-background border border-border rounded-xl text-sm text-foreground focus:outline-none focus:border-primary transition-colors cursor-pointer"
                                >
                                  <option value="">Auto-assign / create placement class</option>
                                  {createClasses.filter(c => c.school_id === createForm.school_id).map(c => (
                                    <option key={c.id} value={c.id}>{c.name}</option>
                                  ))}
                                </select>
                              </div>
                            )}
                            {createErr && <p className="text-rose-600 dark:text-rose-400 text-xs font-semibold">{createErr}</p>}
                        </div>
                        <div className="flex gap-2.5 px-5 py-3.5 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-border bg-card shrink-0">
                            <button type="button" onClick={() => setShowCreate(false)}
                                className="flex-1 min-h-11 px-4 rounded-xl text-xs font-bold text-foreground bg-background border border-border hover:bg-muted transition-all">
                                Cancel
                            </button>
                            <button type="button" onClick={handleCreate} disabled={creating}
                                className="flex-1 min-h-11 flex items-center justify-center gap-2 px-4 rounded-xl text-xs font-black bg-primary hover:opacity-95 text-primary-foreground transition-all disabled:opacity-50 shadow-sm">
                                {creating ? <ArrowPathIcon className="w-4 h-4 animate-spin" /> : <><CheckIcon className="w-4 h-4" /> Create User</>}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* ── Edit User Bottom Sheet / Modal (Pinned Header + Sticky App Footer) ── */}
            {editing && (
                <div className="mobile-native-dialog fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-foreground/40 backdrop-blur-sm">
                    <div role="dialog" aria-modal="true" aria-label="Edit User" className="bg-card border border-border rounded-t-3xl sm:rounded-2xl w-full sm:max-w-md shadow-2xl flex flex-col max-h-[92dvh] overflow-hidden">
                        <div className="sm:hidden flex justify-center pt-2.5 pb-1 shrink-0">
                            <div className="w-10 h-1 rounded-full bg-muted-foreground/30" />
                        </div>
                        <div className="flex items-center justify-between px-5 py-3.5 sm:py-4 border-b border-border shrink-0">
                            <div className="min-w-0">
                                <h2 className="text-base font-black text-foreground">Edit User</h2>
                                <p className="text-xs text-muted-foreground truncate mt-0.5">{editing.email}</p>
                            </div>
                            <button
                                type="button"
                                aria-label="Close edit user modal"
                                onClick={() => setEditing(null)}
                                className="p-2 rounded-xl hover:bg-muted text-muted-foreground hover:text-foreground transition-all"
                            >
                                <XMarkIcon className="w-5 h-5" />
                            </button>
                        </div>

                        <div className="p-5 space-y-4 overflow-y-auto flex-1 min-h-0 overscroll-contain">
                            <div>
                                <label className="block text-xs font-bold text-muted-foreground mb-1">Full Name</label>
                                <input
                                    value={editForm.full_name}
                                    onChange={e => setEditForm(p => ({ ...p, full_name: e.target.value }))}
                                    className="w-full min-h-11 px-3.5 py-2.5 bg-background border border-border rounded-xl text-sm text-foreground focus:outline-none focus:border-primary transition-colors"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-muted-foreground mb-1">Role</label>
                                <div className="w-full px-3.5 py-2.5 bg-muted/40 border border-border rounded-xl text-sm font-bold text-foreground capitalize">{editForm.role}</div>
                                <p className="mt-1 text-[11px] text-muted-foreground">Roles stay fixed to protect linked academic and finance records.</p>
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-muted-foreground mb-1">Phone (optional)</label>
                                <input
                                    value={editForm.phone}
                                    onChange={e => setEditForm(p => ({ ...p, phone: e.target.value }))}
                                    placeholder="+234 800 000 0000"
                                    className="w-full min-h-11 px-3.5 py-2.5 bg-background border border-border rounded-xl text-sm text-foreground focus:outline-none focus:border-primary transition-colors placeholder-muted-foreground"
                                />
                            </div>
                            <div className="flex items-center justify-between p-3 bg-background border border-border rounded-xl">
                                <div>
                                    <p className="text-sm font-bold text-foreground">Account Active</p>
                                    <p className="text-xs text-muted-foreground">Inactive users cannot log in</p>
                                </div>
                                <button
                                    type="button"
                                    aria-label="Toggle account active"
                                    onClick={() => setEditForm(p => ({ ...p, is_active: !p.is_active }))}
                                    className={`w-11 h-6 rounded-full transition-all flex-shrink-0 relative ${editForm.is_active ? 'bg-emerald-600' : 'bg-muted'}`}
                                >
                                    <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-card shadow-sm transition-all ${editForm.is_active ? 'left-[22px]' : 'left-0.5'}`} />
                                </button>
                            </div>

                            {editErr && <p className="text-rose-600 dark:text-rose-400 text-xs font-semibold">{editErr}</p>}
                        </div>

                        <div className="flex gap-2.5 px-5 py-3.5 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-border bg-card shrink-0">
                            <button
                                type="button"
                                onClick={() => setEditing(null)}
                                className="flex-1 min-h-11 px-4 rounded-xl text-xs font-bold text-foreground bg-background border border-border hover:bg-muted transition-all"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                onClick={saveEdit}
                                disabled={saving}
                                className="flex-1 min-h-11 flex items-center justify-center gap-2 px-4 rounded-xl text-xs font-black bg-primary hover:opacity-95 text-primary-foreground transition-all shadow-sm disabled:opacity-50"
                            >
                                {saving ? (
                                    <ArrowPathIcon className="w-4 h-4 animate-spin" />
                                ) : (
                                    <><CheckIcon className="w-4 h-4" /> Save Changes</>
                                )}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* ── Reset Password Bottom Sheet / Modal (Generate + Show/Hide + Copy) ── */}
            {resetTarget && (
                <div className="mobile-native-dialog fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-0 sm:p-4">
                    <div className="absolute inset-0 bg-foreground/40 backdrop-blur-sm" onClick={() => { setResetTarget(null); setResetDonePw(null); setResetMsg(null); }} />
                    <div role="dialog" aria-modal="true" aria-label="Reset User Password" className="relative w-full sm:max-w-md bg-card border border-border rounded-t-3xl sm:rounded-2xl shadow-2xl flex flex-col max-h-[90dvh] overflow-hidden">
                        <div className="sm:hidden flex justify-center pt-2.5 pb-1 shrink-0">
                            <div className="w-10 h-1 rounded-full bg-muted-foreground/30" />
                        </div>
                        <div className="flex items-center justify-between px-5 py-3.5 sm:py-4 border-b border-border shrink-0">
                            <div className="min-w-0">
                                <h2 className="text-base font-black text-foreground">Reset Password</h2>
                                <p className="text-xs text-muted-foreground truncate mt-0.5">{resetTarget.name}{resetTarget.email ? ` · ${resetTarget.email}` : ''}</p>
                            </div>
                            <button type="button" aria-label="Close reset password modal" onClick={() => { setResetTarget(null); setResetDonePw(null); setResetMsg(null); }} className="p-2 rounded-xl hover:bg-muted text-muted-foreground hover:text-foreground transition-colors">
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
                                <div className="flex gap-2.5">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            const text = resetTarget.email
                                                ? `Login for ${resetTarget.name}\nEmail: ${resetTarget.email}\nNew Password: ${resetDonePw}`
                                                : `New Password for ${resetTarget.name}: ${resetDonePw}`;
                                            void navigator.clipboard?.writeText(text);
                                            setResetCopied(true);
                                        }}
                                        className="flex-1 min-h-11 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-black transition-colors"
                                    >
                                        {resetCopied ? 'Copied Login Details!' : 'Copy Login Details'}
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => { setResetTarget(null); setResetDonePw(null); setResetMsg(null); }}
                                        className="min-h-11 px-4 rounded-xl border border-border bg-background hover:bg-muted text-foreground text-xs font-bold transition-colors"
                                    >
                                        Done
                                    </button>
                                </div>
                            </div>
                        ) : (
                            <>
                                <form id="reset-user-pw-form" onSubmit={handleResetPw} className="p-5 space-y-4 overflow-y-auto flex-1 min-h-0">
                                    {resetMsg && (
                                        <div className={`rounded-xl px-4 py-3 text-xs font-semibold border ${resetMsg.ok ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-700 dark:text-emerald-300' : 'bg-rose-500/10 border-rose-500/20 text-rose-600 dark:text-rose-400'}`}>
                                            {resetMsg.text}
                                        </div>
                                    )}
                                    <div className="space-y-2">
                                        <div className="flex items-center justify-between gap-2">
                                            <label htmlFor="reset-user-pw-input" className="text-xs font-bold text-muted-foreground">New Password</label>
                                            <div className="flex items-center gap-2">
                                                <button type="button" onClick={() => setResetPw(generateTempPassword())} className="text-[11px] font-black text-primary hover:underline">Generate New</button>
                                                <button type="button" onClick={() => setShowResetPw(v => !v)} className="text-[11px] font-bold text-muted-foreground hover:text-foreground">{showResetPw ? 'Hide' : 'Show'}</button>
                                            </div>
                                        </div>
                                        <input id="reset-user-pw-input" type={showResetPw ? 'text' : 'password'} required minLength={8} value={resetPw} onChange={e => setResetPw(e.target.value)}
                                            placeholder="Minimum 8 characters"
                                            className="w-full min-h-11 px-3.5 py-2.5 bg-background border border-border rounded-xl text-sm font-mono font-bold text-foreground focus:outline-none focus:border-amber-500 transition-colors placeholder-muted-foreground" />
                                        <p className="text-[11px] text-muted-foreground">
                                            {resetPw.length < 8
                                                ? `Enter at least ${8 - resetPw.length} more character${8 - resetPw.length === 1 ? '' : 's'}.`
                                                : 'Ready to update — you can copy the login details right after saving.'}
                                        </p>
                                    </div>
                                </form>
                                <div className="flex gap-2.5 px-5 py-3.5 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-border bg-card shrink-0">
                                    <button type="button" onClick={() => { setResetTarget(null); setResetDonePw(null); setResetMsg(null); }}
                                        className="flex-1 min-h-11 bg-background hover:bg-muted text-foreground text-xs font-bold rounded-xl border border-border transition-colors">
                                        Cancel
                                    </button>
                                    <button type="submit" form="reset-user-pw-form" disabled={resetting || resetPw.length < 8}
                                        className="flex-1 min-h-11 flex items-center justify-center gap-2 bg-amber-800 hover:bg-amber-900 text-white text-xs font-black rounded-xl transition-colors disabled:opacity-50">
                                        {resetting ? <ArrowPathIcon className="w-4 h-4 animate-spin" /> : <CheckCircleIcon className="w-4 h-4" />}
                                        {resetting ? 'Updating…' : 'Set Password'}
                                    </button>
                                </div>
                            </>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}
