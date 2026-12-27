// @refresh reset
'use client';

import { printHtml } from '@/lib/print/print-document';
import { useState, useEffect } from 'react';
import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/contexts/auth-context';
import { suggestEmailFix } from '@/lib/email-typo';
import {
    XMarkIcon, UserIcon, EnvelopeIcon, PhoneIcon,
    BuildingOfficeIcon, BookOpenIcon, CheckIcon, ArrowPathIcon,
    ExclamationTriangleIcon, ClipboardDocumentListIcon,
} from '@/lib/icons';
import { toast } from 'sonner';
import { qrDataUrl } from '@/lib/cards/qr';
import { SCHOOL_SECTIONS, SchoolClassOptions } from '@/components/classes/GradeSelect';
import { gradesOf, placeLearner } from '@/lib/classes/place-learner';
import type { PromotionClassRow } from '@/lib/classes/class-promotion';
import { readTypedLine } from '@/lib/classes/add-learners';
import { buildWaMessage } from '@/lib/credentials/login-message';
import { manualWhatsAppUrl } from '@/lib/whatsapp/approval';

interface AddStudentModalProps {
    isOpen: boolean;
    onClose: () => void;
    onSuccess: () => void;
    initialData?: any;
    /** If provided, the student is auto-activated and enrolled into this class after registration */
    classId?: string;
    inline?: boolean;
}

const PICK = 'w-full min-h-11 pl-9 pr-4 py-2.5 bg-card border border-border rounded-none text-sm text-foreground focus:outline-none focus:border-primary transition-colors cursor-pointer';

const DEFAULT_FORM = {
    full_name: '', parent_email: '', parent_name: '', parent_phone: '',
    school_id: '', school_name: '', grade_level: '', class_arm: '', class_id: '', city: '', state: '',
};

interface Credentials {
    email: string;
    tempPassword: string;
    name: string;
    className: string | null;
    grade_level: string;
    studentId: string;
    parentName: string;
    parentPhone: string;
    parentEmail: string;
    schoolName: string;
    sent: { email: boolean; whatsapp: boolean };
    parentLogin: { email: string; password: string | null } | null;
}

export function AddStudentModal({ isOpen, onClose, onSuccess, initialData, classId, inline }: AddStudentModalProps) {
    const { profile } = useAuth();
    const [form, setForm] = useState(DEFAULT_FORM);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const [schools, setSchools] = useState<{ id: string; name: string }[]>([]);
    const [credentials, setCredentials] = useState<Credentials | null>(null);
    const [schoolsLoading, setSchoolsLoading] = useState(false);
    const [schoolLoadError, setSchoolLoadError] = useState('');
    const [classes, setClasses] = useState<PromotionClassRow[]>([]);
    const [family, setFamily] = useState<string[]>([]);

    // If this cannot load, the server still finds the class from the school and class in school.
    useEffect(() => {
        if (!isOpen || initialData) return;
        let gone = false;
        fetch('/api/classes').then(r => (r.ok ? r.json() : null)).then(j => { if (!gone) setClasses(j?.data ?? []); }).catch(() => {});
        return () => { gone = true; };
    }, [isOpen, initialData]);

    // Opened from a class: its school is known, and so is the class in school when it takes only one.
    const openedFrom = classId ? classes.find(c => c.id === classId) : undefined;
    useEffect(() => {
        if (!openedFrom?.school_id) return;
        const grades = gradesOf(openedFrom);
        setForm(prev => ({
            ...prev,
            school_id: prev.school_id || openedFrom.school_id!,
            school_name: prev.school_name || schools.find(s => s.id === openedFrom.school_id)?.name || '',
            grade_level: prev.grade_level || (grades.length === 1 ? grades[0] : ''),
        }));
    }, [openedFrom, schools]);

    useEffect(() => {
        if (!isOpen) return;

        setCredentials(null);
        setSchoolLoadError('');
        setFamily([]);

        if (initialData) {
            setForm({
                full_name: initialData.full_name || '',
                parent_email: initialData.parent_email || '',
                parent_name: initialData.parent_name || '',
                parent_phone: initialData.parent_phone || '',
                school_id: initialData.school_id || '',
                school_name: initialData.school_name || '',
                grade_level: initialData.grade_level || '',
                class_arm: initialData.class_arm || '',
                class_id: '',
                city: initialData.city || '',
                state: initialData.state || '',
            });
        } else if (profile?.role === 'school') {
            setForm({ ...DEFAULT_FORM, school_id: profile.school_id || '', school_name: profile.school_name || '' });
        } else {
            setForm(DEFAULT_FORM);
        }

        if (profile?.role === 'school') {
            setSchools([]);
            setSchoolsLoading(false);
        } else {
            const client = createClient();
            const fetchSchools = async () => {
                setSchoolsLoading(true);
                let query = client
                    .from('schools')
                    .select('id, name')
                    .eq('status', 'approved')
                    .order('name');

                if (profile?.role === 'teacher') {
                    const { data: assignments } = await client
                        .from('teacher_schools')
                        .select('school_id')
                        .eq('teacher_id', profile.id);
                    const ids = assignments?.map((a: any) => a.school_id).filter(Boolean) || [];
                    if (profile.school_id) ids.push(profile.school_id);
                    const uniqueIds = Array.from(new Set(ids));
                    if (uniqueIds.length > 0) query = query.in('id', uniqueIds);
                }

                const { data, error: loadError } = await query;
                const schoolList = data ?? [];
                setSchools(schoolList);
                setSchoolLoadError(loadError ? 'Registered schools could not be loaded. Please try again.' : '');

                if (initialData && !initialData.school_id && initialData.school_name) {
                    const match = schoolList.find(s => s.name === initialData.school_name);
                    if (match) setForm(prev => ({ ...prev, school_id: match.id, school_name: match.name }));
                } else if (profile?.role === 'teacher' && schoolList.length === 1 && !initialData) {
                    setForm(prev => ({ ...prev, school_id: schoolList[0].id, school_name: schoolList[0].name }));
                }
                setSchoolsLoading(false);
            };
            void fetchSchools();
        }
    }, [isOpen, initialData, profile]);

    const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
        // A new class in school means a new pick, so an earlier choice does not follow it.
        setForm(prev => ({ ...prev, [e.target.name]: e.target.value, ...(e.target.name === 'grade_level' ? { class_id: '' } : {}) }));

    /** "Ada Obi JSS 2" gives the name and the class in school. */
    const readName = () => {
        const { name, grade } = readTypedLine(form.full_name);
        if (grade) setForm(prev => ({ ...prev, full_name: name, grade_level: prev.grade_level || grade }));
    };

    /** A number we already know fills in the parent, so staff do not type a family twice. */
    const readPhone = async () => {
        setFamily([]);
        if (initialData || form.parent_phone.replace(/\D/g, '').length < 10) return;
        const known = await fetch(`/api/students?parentPhone=${encodeURIComponent(form.parent_phone)}`).then(r => (r.ok ? r.json() : null)).catch(() => null);
        if (!known?.parent) return;
        setFamily(known.children ?? []);
        setForm(prev => ({ ...prev, parent_name: prev.parent_name || known.parent.name || '', parent_email: prev.parent_email || known.parent.email || '' }));
    };

    // Gentle "did you mean …?" hint for obvious typos (gmial.com, .con …).
    const parentEmailFix = suggestEmailFix(form.parent_email);

    const place = placeLearner(classes, { schoolId: form.school_id, grade: form.grade_level, teacherId: profile?.role === 'teacher' ? profile.id : null });
    const goesInto = classId || form.class_id || place.pick?.id || '';
    // Only staff who can make a login place a learner.
    const showsClass = !initialData && !classId && profile?.role !== 'school' && Boolean(form.school_id) && classes.length > 0;

    const [requiresVerification, setRequiresVerification] = useState<{ message: string } | null>(null);

    const handleSubmit = async (e: React.FormEvent, force: boolean = false) => {
        if (e) e.preventDefault();
        if (!form.full_name.trim()) {
            setError('Type the learner\u2019s full name.');
            return;
        }
        if (!form.school_id.trim()) {
            setError('Select a registered school from the list.');
            return;
        }
        setLoading(true);
        setError('');
        if (!force) setRequiresVerification(null);

        try {
            if (initialData) {
                const schoolId = profile?.role === 'school'
                    ? profile.school_id
                    : form.school_id;
                const res = await fetch(`/api/students/${initialData.id}`, {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        ...form,
                        // The list may not carry the section, so an untouched one is left alone.
                        class_arm: form.class_arm === (initialData.class_arm || '') ? undefined : form.class_arm,
                        // Only a changed address is sent: an untouched one must not re-check the family.
                        parent_email: form.parent_email.trim() === (initialData.parent_email || '') ? undefined : form.parent_email.trim(),
                        name: form.full_name,
                        ...(schoolId ? { school_id: schoolId } : {}),
                    }),
                });
                const json = await res.json();
                if (!res.ok) throw new Error(json.error || 'Failed to update student');
            } else {
                const schoolId = profile?.role === 'school'
                    ? profile.school_id
                    : form.school_id;
                const res = await fetch('/api/students', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        ...form,
                        name: form.full_name,
                        enrollment_type: 'school',
                        status: 'pending',
                        school_id: schoolId || null,
                        created_by: profile?.id,
                        force: force,
                    }),
                });
                const json = await res.json();
                
                if (res.status === 409 && json.requiresVerification) {
                    setRequiresVerification({ message: json.message });
                    setLoading(false);
                    return;
                }

                if (!res.ok) throw new Error(json.error || 'Failed to add student');

                // Respect "Instant Student Access" (lms_auto_portals). When it's OFF the student
                // stays a pending application — UNLESS placed straight into a class (explicit intent).
                const shouldActivate = json.auto_activate !== false || !!classId;
                if (json.student?.id && shouldActivate) {
                    const actRes = await fetch('/api/students/activate', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ studentId: json.student.id, classId: goesInto || undefined }),
                    });
                    const actJson = await actRes.json();

                    if (!actRes.ok) toast.error(`${form.full_name} is saved, but the login is not made yet. ${actJson.error || ''}`.trim());
                    if (actRes.ok && actJson.portalUserId) {
                        if (classId) {
                            const joinRes = await fetch(`/api/classes/${classId}/enroll`, {
                                method: 'PUT',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ studentIds: [actJson.portalUserId] }),
                            });
                            if (!joinRes.ok) toast.error(`${form.full_name} has a login, but could not join this class. ${(await joinRes.json().catch(() => ({})))?.error || ''}`.trim());
                        }

                        if (!actJson.alreadyActivated && actJson.tempPassword) {
                            setCredentials({
                                email: actJson.email,
                                tempPassword: actJson.tempPassword,
                                name: form.full_name,
                                className: actJson.className ?? null,
                                grade_level: [form.grade_level, form.class_arm].filter(Boolean).join(' '),
                                studentId: json.student.id,
                                parentName: form.parent_name.trim() || 'Parent',
                                parentPhone: form.parent_phone.trim(),
                                parentEmail: form.parent_email.trim(),
                                schoolName: form.school_name,
                                sent: actJson.sent ?? { email: false, whatsapp: false },
                                parentLogin: actJson.parentLogin ?? null,
                            });
                            // The next learner is usually from the same school and class.
                            setForm(prev => ({ ...DEFAULT_FORM, school_id: prev.school_id, school_name: prev.school_name, grade_level: prev.grade_level, class_id: prev.class_id, city: prev.city, state: prev.state }));
                            setFamily([]);
                            return;
                        }
                    }
                }
            }
            setForm(DEFAULT_FORM);
            onSuccess();
            onClose();
        } catch (err: any) {
            setError(err?.message ?? 'Failed to add student. Please try again.');
        } finally {
            setLoading(false);
        }
    };

    if (!isOpen && !inline) return null;

    // ── Credentials screen ────────────────────────────────────────────────────
    if (credentials) {
        const handlePrint = async () => {
            const dateStr = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
            const classLabel = credentials.grade_level || credentials.className || '';
            const qrSrc = await qrDataUrl('https://rillcod.com/login');
            const html = `
                <html><head><title>Access Card — ${credentials.name}</title>
                <style>
                    @page { size: A4 portrait; margin: 20mm; }
                    * { box-sizing: border-box; margin: 0; padding: 0; }
                    body { font-family: 'Inter', 'Segoe UI', system-ui, sans-serif; color: #111827; background: #fff; display: flex; align-items: flex-start; justify-content: center; }
                    .card { border: 1px solid #d1d5db; width: 100%; max-width: 480px; display: flex; flex-direction: column; overflow: hidden; }
                    .chdr { background: #ea580c; padding: 12px 18px; display: flex; align-items: center; gap: 10px; }
                    .logo { width: 32px; height: 32px; object-fit: contain; flex-shrink: 0; }
                    .org-name { font-size: 14px; font-weight: 900; color: #fff; text-transform: uppercase; letter-spacing: 0.5px; line-height: 1; }
                    .org-web { font-size: 9px; color: rgba(255,255,255,0.8); font-weight: 700; margin-top: 3px; }
                    .cbadge { margin-left: auto; background: rgba(0,0,0,0.22); color: #fff; padding: 5px 12px; font-size: 9px; font-weight: 900; text-transform: uppercase; letter-spacing: 1px; flex-shrink: 0; }
                    .cbody { display: flex; min-height: 160px; }
                    .info { flex: 1; padding: 18px 20px; display: flex; flex-direction: column; gap: 10px; border-right: 1px solid #f3f4f6; }
                    .sname { font-size: 22px; font-weight: 900; color: #111; text-transform: uppercase; line-height: 1.15; }
                    .grade-tag { display: inline-block; background: #ea580c; color: #fff; padding: 2px 10px; font-size: 9px; font-weight: 900; text-transform: uppercase; }
                    .sep { height: 1px; background: #f3f4f6; }
                    .field { display: flex; flex-direction: column; gap: 3px; }
                    .lbl { font-size: 7.5px; font-weight: 700; color: #9ca3af; text-transform: uppercase; letter-spacing: 1px; }
                    .val { font-size: 13px; font-weight: 700; font-family: monospace; color: #111; word-break: break-all; }
                    .val-accent { font-size: 13px; font-weight: 800; font-family: monospace; color: #ea580c; }
                    .qrp { width: 160px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; padding: 18px 16px; background: #fafafa; flex-shrink: 0; }
                    .qr { width: 130px; height: 130px; border: 1px solid #e5e7eb; display: block; }
                    .qrl { font-size: 7px; color: #9ca3af; text-transform: uppercase; letter-spacing: 1px; text-align: center; font-weight: 600; }
                    .cftr { display: flex; justify-content: space-between; align-items: center; padding: 8px 18px; border-top: 1px solid #f3f4f6; font-size: 7.5px; color: #9ca3af; font-weight: 600; background: #fafafa; }
                    .cftr-r { font-family: monospace; color: #374151; font-weight: 900; font-size: 8px; }
                    @media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
                </style>
                </head><body>
                <div class="card">
                    <div class="chdr">
                        <img src="${window.location.origin}/logo.png" class="logo" />
                        <div>
                            <div class="org-name">RILLCOD TECHNOLOGIES</div>
                            <div class="org-web">www.rillcod.com</div>
                        </div>
                        <div class="cbadge">Student Access Card</div>
                    </div>
                    <div class="cbody">
                        <div class="info">
                            <div class="sname">${credentials.name}</div>
                            ${classLabel ? `<div class="grade-tag">${classLabel}</div>` : ''}
                            <div class="sep"></div>
                            <div class="field">
                                <div class="lbl">Rillcod login</div>
                                <div class="val">${credentials.email}</div>
                            </div>
                            <div class="field">
                                <div class="lbl">Temporary Password</div>
                                <div class="val-accent">${credentials.tempPassword}</div>
                            </div>
                        </div>
                        <div class="qrp">
                            <img src="${qrSrc}" class="qr" />
                            <div class="qrl">Scan to login</div>
                        </div>
                    </div>
                    <div class="cftr">
                        <span>rillcod.com/login · Keep this card safe</span>
                        <span class="cftr-r">Issued ${dateStr}</span>
                    </div>
                </div>
                </body></html>
            `;
            printHtml(html);
        };

        const { sent, parentPhone, parentEmail } = credentials;
        const openWhatsApp = () => {
            window.open(manualWhatsAppUrl(parentPhone, buildWaMessage(
                credentials.parentName, credentials.schoolName || null,
                credentials.parentLogin ? { ...credentials.parentLogin, label: 'Parent' } : null,
                [{ email: credentials.email, password: credentials.tempPassword, label: 'Learner' }],
                window.location.origin,
            )), '_blank', 'noopener,noreferrer');
            void fetch(`/api/students/${credentials.studentId}/messaged`, {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ about: 'login' }),
            }).then(r => { if (!r.ok) toast.error('WhatsApp opened, but we could not record it.'); }).catch(() => toast.error('WhatsApp opened, but we could not record it.'));
        };
        const button = 'min-h-11 rounded-xl px-4 text-sm font-semibold';
        const plain = `${button} border border-border bg-background text-foreground hover:bg-muted`;
        const main = `${button} bg-primary text-primary-foreground hover:opacity-90`;

        return (
            <div className="fixed inset-0 z-[100] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Learner added">
                <div className="absolute inset-0 bg-foreground/35 backdrop-blur-sm" />
                <div className="relative max-h-[90dvh] w-full max-w-md space-y-4 overflow-y-auto rounded-2xl border border-border bg-card p-5 shadow-2xl">
                    <div>
                        <h2 className="text-lg font-bold text-foreground">{credentials.name} is added</h2>
                        <p className="text-sm text-muted-foreground">{[credentials.grade_level, credentials.className].filter(Boolean).join(' · ')}</p>
                    </div>
                    <dl className="space-y-3 rounded-xl border border-border p-4 text-sm">
                        {[['Rillcod login', credentials.email], ['Password', credentials.tempPassword]].map(([label, value]) => (
                            <div key={label} className="flex items-center justify-between gap-3">
                                <div className="min-w-0">
                                    <dt className="text-muted-foreground">{label}</dt>
                                    <dd className="select-all break-all font-mono font-semibold text-foreground">{value}</dd>
                                </div>
                                <button type="button" aria-label={`Copy ${label}`} onClick={() => { void navigator.clipboard.writeText(value).then(() => toast.success('Copied')); }}
                                    className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-border text-foreground hover:bg-muted">
                                    <ClipboardDocumentListIcon className="h-5 w-5" />
                                </button>
                            </div>
                        ))}
                    </dl>
                    <div className="space-y-1 text-sm" role="status">
                        {parentEmail
                            ? sent.email
                                ? <p className="font-semibold text-emerald-800 dark:text-emerald-300">Emailed to {parentEmail}.</p>
                                : <p className="font-semibold text-rose-800 dark:text-rose-300">The email to {parentEmail} did not go. Please check the address.</p>
                            : <p className="text-muted-foreground">No parent email yet.</p>}
                        {sent.whatsapp && <p className="font-semibold text-emerald-800 dark:text-emerald-300">Sent on WhatsApp too.</p>}
                        {!parentPhone && <p className="text-amber-900 dark:text-amber-300">No parent number yet. Please ask for a WhatsApp number.</p>}
                    </div>
                    <div className="grid gap-2">
                        {parentPhone && !sent.whatsapp && <button type="button" onClick={openWhatsApp} className={main}>Send to parent on WhatsApp</button>}
                        <div className="grid grid-cols-2 gap-2">
                            <button type="button" onClick={() => void handlePrint()} className={plain}>Print card</button>
                            <button type="button" onClick={() => setCredentials(null)} className={plain}>Add another</button>
                        </div>
                        <button type="button" onClick={() => { setCredentials(null); setForm(DEFAULT_FORM); onSuccess(); onClose(); }} className={parentPhone && !sent.whatsapp ? plain : main}>Done</button>
                    </div>
                </div>
            </div>
        );
    }

    // ── Main form ─────────────────────────────────────────────────────────────
    const content = (
        <div className={`relative w-full bg-background border border-border border-t-4 border-t-primary rounded-none shadow-2xl overflow-hidden flex flex-col ${inline ? '' : 'max-w-lg max-h-[90dvh]'}`}>

            {/* Header */}
            <div className="flex items-center justify-between p-6 border-b border-border flex-shrink-0">
                <div>
                    <h2 className="font-bold text-foreground">
                        {initialData ? 'Edit learner' : 'Add a learner'}
                    </h2>
                    <p className="text-xs text-muted-foreground mt-0.5">
                        {initialData ? 'Change what is saved' : 'We make the login and the card'}
                    </p>
                </div>
                {!inline && (
                    <button onClick={onClose}
                        className="p-2 hover:bg-muted rounded-none text-muted-foreground hover:text-foreground transition-all">
                        <XMarkIcon className="w-5 h-5" />
                    </button>
                )}
            </div>

            {/* Scrollable form */}
            <form onSubmit={handleSubmit} className={`flex flex-col ${inline ? 'flex-1' : 'overflow-y-auto flex-1'}`}>
                <div className="p-6 space-y-5">

                    {error && (
                        <div className="flex items-start gap-3 bg-rose-500/10 border border-rose-500/20 border-l-4 border-l-rose-500 px-4 py-3 rounded-none">
                            <ExclamationTriangleIcon className="w-4 h-4 text-rose-400 flex-shrink-0 mt-0.5" />
                            <p className="text-xs text-rose-400">{error}</p>
                        </div>
                    )}

                    {requiresVerification && (
                        <div className="bg-amber-500/10 border border-amber-500/20 border-l-4 border-l-amber-500 px-4 py-4 rounded-none space-y-3">
                            <div className="flex items-start gap-3">
                                <ExclamationTriangleIcon className="w-5 h-5 text-amber-400 flex-shrink-0 mt-0.5" />
                                <div className="space-y-1">
                                    <p className="text-xs font-bold text-amber-200">Duplicate Name Detected</p>
                                    <p className="text-[11px] text-amber-200/80 leading-relaxed">{requiresVerification.message}</p>
                                </div>
                            </div>
                            <div className="flex gap-2 pl-8">
                                <button
                                    type="button"
                                    onClick={(e) => handleSubmit(e, true)}
                                    className="px-3 py-1.5 bg-amber-600 hover:bg-amber-500 text-primary-foreground text-[10px] font-bold uppercase tracking-wider transition-all"
                                >
                                    Proceed Anyway
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setRequiresVerification(null)}
                                    className="px-3 py-1.5 bg-muted text-muted-foreground hover:text-foreground text-[10px] font-bold uppercase tracking-wider transition-all"
                                >
                                    Cancel
                                </button>
                            </div>
                        </div>
                    )}

                    {/* Full Name */}
                    <Field label="Learner's full name" required>
                        <IconInput icon={UserIcon} name="full_name" type="text" placeholder="First name and surname"
                            value={form.full_name} onChange={handleChange} onBlur={readName} required />
                    </Field>

                    {/* Parent + Email */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <Field label="Parent's WhatsApp number">
                            <IconInput icon={PhoneIcon} name="parent_phone" type="tel" placeholder="0803 123 4567"
                                value={form.parent_phone} onChange={handleChange} onBlur={() => void readPhone()} />
                            {family.length > 0
                                ? <p role="status" className="mt-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300">We know this parent: {family.slice(0, 3).join(', ')}. We filled in what we have.</p>
                                : <p className="mt-1.5 text-xs text-muted-foreground">The best way to reach them.</p>}
                        </Field>
                        <Field label="Parent's name">
                            <IconInput icon={UserIcon} name="parent_name" type="text" placeholder="Parent or guardian"
                                value={form.parent_name} onChange={handleChange} />
                        </Field>
                        <Field label="Parent's own email (if you have it)">
                            <IconInput icon={EnvelopeIcon} name="parent_email" type="email" placeholder="parent@gmail.com"
                                value={form.parent_email} onChange={handleChange} />
                            {parentEmailFix ? (
                                <button
                                    type="button"
                                    onClick={() => setForm(prev => ({ ...prev, parent_email: parentEmailFix }))}
                                    className="mt-1.5 min-h-9 text-xs font-bold text-amber-700 dark:text-amber-300"
                                >
                                    Did you mean <span className="underline">{parentEmailFix}</span>? Tap to fix
                                </button>
                            ) : (
                                <p className="mt-1.5 text-xs text-muted-foreground">{initialData ? 'Results go here.' : 'The login goes here at once, and results later.'}</p>
                            )}
                        </Field>
                    </div>

                    {/* School */}
                    <Field label="School" required={!initialData}>
                        <div className="relative group">
                            <BuildingOfficeIcon className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground group-focus-within:text-primary transition-colors z-10" />
                            {profile?.role === 'school' ? (
                                <div className="w-full pl-9 pr-4 py-2.5 bg-card border border-border rounded-none text-sm text-foreground flex items-center gap-2">
                                    <span className="flex-1 truncate">{form.school_name || 'Your school'}</span>
                                    <span className="text-[10px] text-muted-foreground font-semibold uppercase tracking-wider">Fixed</span>
                                </div>
                            ) : (
                                <select
                                    name="school_id"
                                    value={form.school_id}
                                    onChange={e => {
                                        const selected = schools.find(s => s.id === e.target.value);
                                        setForm(prev => ({
                                            ...prev,
                                            school_id: e.target.value,
                                            school_name: selected?.name || '',
                                            class_id: '',
                                        }));
                                    }}
                                    required
                                    disabled={schoolsLoading || Boolean(schoolLoadError) || schools.length === 0}
                                    className="w-full pl-9 pr-4 py-2.5 bg-card border border-border rounded-none text-sm text-foreground focus:outline-none focus:border-primary transition-colors appearance-none cursor-pointer disabled:cursor-not-allowed disabled:opacity-60">
                                    <option value="" className="bg-background">
                                        {schoolsLoading ? 'Loading registered schools...' : schools.length ? 'Select registered school...' : 'No registered schools available'}
                                    </option>
                                    {schools.map(s => <option key={s.id} value={s.id} className="bg-background">{s.name}</option>)}
                                </select>
                            )}
                        </div>
                        {profile?.role !== 'school' && (
                            <p className={`mt-1.5 text-[10px] ${schoolLoadError ? 'font-semibold text-rose-400' : 'text-muted-foreground'}`}>
                                {schoolLoadError || 'Only registered schools can be selected. Add and approve a school first if it is not listed.'}
                            </p>
                        )}
                    </Field>

                    {/* Grade + Section */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <Field label="Class in school">
                            <div className="relative group">
                                <BookOpenIcon className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground group-focus-within:text-primary transition-colors z-10" />
                                <select name="grade_level" aria-label="Class in school" value={form.grade_level} onChange={handleChange} className={PICK}>
                                    <option value="">Choose, like Basic 4 or JSS 1</option>
                                    <SchoolClassOptions />
                                </select>
                            </div>
                        </Field>
                        <Field label="Section (if the school has one)">
                            <div className="relative group">
                                <BookOpenIcon className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground group-focus-within:text-primary transition-colors z-10" />
                                <select name="class_arm" aria-label="Section" value={form.class_arm} onChange={handleChange} className={PICK}>
                                    <option value="">No section, or not sure</option>
                                    {form.class_arm && !SCHOOL_SECTIONS.some(s => s === form.class_arm) && <option value={form.class_arm}>{form.class_arm}</option>}
                                    {SCHOOL_SECTIONS.map(s => <option key={s} value={s}>{s}</option>)}
                                </select>
                            </div>
                        </Field>
                    </div>

                    {openedFrom && <p className="text-sm text-foreground">Goes into <strong>{openedFrom.name}</strong>.</p>}
                    {showsClass && (
                        <Field label="Rillcod class">
                            <div className="relative group">
                                <BookOpenIcon className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground z-10" />
                                <select name="class_id" aria-label="Rillcod class" value={goesInto} onChange={handleChange} className={PICK}>
                                    {!goesInto && <option value="">{form.grade_level ? 'We will find or make one' : 'We pick it from the class in school'}</option>}
                                    {place.fits.length > 0 && <optgroup label={`Takes ${form.grade_level}`}>{place.fits.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>}
                                    {place.others.length > 0 && <optgroup label="Other classes">{place.others.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>}
                                </select>
                            </div>
                            {place.fits.length > 1 && !form.class_id
                                ? <p className="mt-1.5 text-xs font-semibold text-amber-900 dark:text-amber-300">{place.fits.length} classes take {form.grade_level}. We picked the closest. Please check it.</p>
                                : <p className="mt-1.5 text-xs text-muted-foreground">{form.class_id ? 'You chose this class.' : place.pick ? 'Picked for you.' : form.grade_level ? `No class here takes ${form.grade_level} yet.` : 'Choose the class in school first.'}</p>}
                        </Field>
                    )}

                    {/* Location */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <Field label="City">
                            <input name="city" type="text" placeholder="City" value={form.city} onChange={handleChange}
                                className="w-full px-4 py-2.5 bg-card border border-border rounded-none text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary transition-colors" />
                        </Field>
                        <Field label="State">
                            <input name="state" type="text" placeholder="State" value={form.state} onChange={handleChange}
                                className="w-full px-4 py-2.5 bg-card border border-border rounded-none text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary transition-colors" />
                        </Field>
                    </div>
                </div>

                {/* Footer actions */}
                <div className="flex gap-px border-t border-border flex-shrink-0 mt-auto">
                    {!inline && (
                        <button type="button" onClick={onClose}
                            className="flex-1 py-3.5 bg-muted hover:bg-muted/80 text-muted-foreground hover:text-foreground text-xs font-bold transition-all border-r border-border rounded-none">
                            Cancel
                        </button>
                    )}
                    <button type="submit" disabled={loading || !form.school_id || schoolsLoading || Boolean(schoolLoadError)}
                        className="flex-[2] flex items-center justify-center gap-2 py-3.5 bg-primary hover:bg-primary text-primary-foreground text-xs font-bold transition-all disabled:opacity-50 active:scale-[0.98] rounded-none">
                        {loading
                            ? <><ArrowPathIcon className="w-4 h-4 animate-spin" /> Saving…</>
                            : <><CheckIcon className="w-4 h-4" /> {initialData ? 'Save' : 'Add learner'}</>}
                    </button>
                </div>
            </form>
        </div>
    );

    if (inline) return content;

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
            <div className="absolute inset-0 bg-foreground/35 backdrop-blur-sm" onClick={onClose} />
            {content}
        </div>
    );
}

/* ── Sub-components ─────────────────────────────────────── */
function Field({ label, children, required }: { label: string; children: React.ReactNode; required?: boolean }) {
    return (
        <div className="space-y-1.5">
            <label className="block text-xs text-muted-foreground font-semibold">
                {label}{required && <span className="text-primary ml-1">*</span>}
            </label>
            {children}
        </div>
    );
}

function IconInput({ icon: Icon, name, type, placeholder, value, onChange, onBlur, required }: {
    icon: any; name: string; type: string; placeholder: string;
    value: string; onChange: (e: React.ChangeEvent<HTMLInputElement>) => void; onBlur?: () => void; required?: boolean;
}) {
    return (
        <div className="relative group">
            <Icon className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground group-focus-within:text-primary transition-colors z-10" />
            <input name={name} type={type} placeholder={placeholder} value={value}
                onChange={onChange} onBlur={onBlur} required={required}
                className="w-full pl-9 pr-4 py-2.5 bg-card border border-border rounded-none text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary transition-colors" />
        </div>
    );
}
