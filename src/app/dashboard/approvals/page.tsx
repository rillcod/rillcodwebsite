// @refresh reset
'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import { Loader2 } from 'lucide-react';
import { allRows } from '@/lib/supabase/fetch-all-rows';
import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/contexts/auth-context';
import { studentApprovalPaymentState } from '@/lib/registration/payment-state';
import { resolveProspectProofDisplay, isPdfProofUrl } from '@/lib/summer-school/payment-proof';
import { manualWhatsAppUrl } from '@/lib/whatsapp/approval';
import Modal from '@/components/ui/Modal';
import { MoreMenu } from '@/components/ui/MoreMenu';
import { Choices, Field, boxLook } from '@/components/forms/FormKit';

function parseProspectNotes(notes: string | null) {
    if (!notes) {
        return { studentPhone: null, plan: null, method: null, receiptUrl: null, trackChoice: null, programme: null, cleanNotes: '' };
    }
    
    const phoneMatch = notes.match(/\[Student Phone:\s*([^\]]+)\]/);
    const planMatch = notes.match(/\[Plan:\s*([^\]]+)\]/);
    const methodMatch = notes.match(/\[Method:\s*([^\]]+)\]/);
    const refMatch = notes.match(/\[Ref:\s*([^\]]+)\]/);
    const trackMatch = notes.match(/\[Track Choice:\s*([^\]]+)\]/);
    const programmeMatch = notes.match(/\[Programme:\s*([^\]]+)\]/);
    
    const cleanNotes = notes
        .replace(/\[Student Phone:\s*([^\]]+)\]/g, '')
        .replace(/\[Plan:\s*([^\]]+)\]/g, '')
        .replace(/\[Method:\s*([^\]]+)\]/g, '')
        .replace(/\[Ref:\s*([^\]]+)\]/g, '')
        .replace(/\[Track Choice:[^\]]+\]/g, '')
        .replace(/\[Programme:[^\]]+\]/g, '')
        .replace(/\[SpecialPage:[^\]]+\]/g, '')
        .trim();
        
    return {
        studentPhone: phoneMatch ? phoneMatch[1].trim() : null,
        plan: planMatch ? planMatch[1].trim() : null,
        method: methodMatch ? methodMatch[1].trim() : null,
        receiptUrl: refMatch ? refMatch[1].trim() : null,
        trackChoice: trackMatch ? trackMatch[1].trim() : null,
        programme: programmeMatch ? programmeMatch[1].trim() : null,
        cleanNotes: cleanNotes,
    };
}

function prospectProgrammeLabel(prospect: any): string {
    return parseProspectNotes(prospect?.notes ?? null).programme
        || String(prospect?.course_interest || '').trim()
        || 'Special programme';
}

function isSpecialProgrammeProspect(prospect: any): boolean {
    const notes = String(prospect?.notes || '');
    const interest = String(prospect?.course_interest || '');
    return /\[SpecialPage:/i.test(notes) || /\[Programme:/i.test(notes) || /summer|special programme/i.test(interest);
}
type Kind = 'student' | 'prospect' | 'school';
type Proof = ReturnType<typeof resolveProspectProofDisplay>;
/** Where one request stands, in the order the office works through them. */
type Stage = 'check' | 'ready' | 'unpaid';
type Row = {
    id: string; kind: Kind; stage: Stage; name: string; who: string; phone: string; email: string;
    joining: string; facts: Array<[string, string]>; proof: Proof | null; at: string; raw: any;
};

const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const naira = (n: number) => `₦${n.toLocaleString('en-NG')}`;
const facts = (list: Array<[string, unknown]>) => list.filter(([, v]) => v != null && String(v).trim() !== '').map(([k, v]): [string, string] => [k, String(v)]);

function studentRow(s: any, proof: Proof | undefined): Row {
    const pay = studentApprovalPaymentState(s);
    return {
        id: s.id, kind: 'student', stage: pay !== 'awaiting_payment' ? 'ready' : proof ? 'check' : 'unpaid',
        name: s.full_name || s.name || 'No name', who: s.parent_name || '', phone: s.parent_phone || '', email: s.parent_email || '',
        joining: s.enrollment_type === 'online' ? 'Online classes' : s.school_name || 'Partner school',
        facts: facts([['Class', s.grade_level || s.current_class], ['Learning', s.course_interest], ['Time', s.preferred_schedule], ['Date of birth', s.date_of_birth && day(s.date_of_birth)], ['Where', [s.city, s.state].filter(Boolean).join(', ')], ['Payment', pay === 'paid' ? 'Paid' : pay === 'staff_registered' ? 'Added by our staff' : '']]),
        proof: proof ?? null, at: s.created_at, raw: s,
    };
}

function prospectRow(s: any, found: Proof | undefined): Row {
    const said = parseProspectNotes(s.notes);
    const proof = found ?? resolveProspectProofDisplay(s.notes);
    return {
        id: s.id, kind: 'prospect', stage: s.status === 'unpaid' ? 'unpaid' : s.status === 'pending_verification' ? 'check' : 'ready',
        name: s.full_name || 'No name', who: s.parent_name || '', phone: s.parent_phone || '', email: s.parent_email || s.email || '',
        joining: prospectProgrammeLabel(s),
        facts: facts([['Class', s.grade], ['Age', s.age], ['Attending', s.preferred_schedule], ['School', s.school_name], ['Paying', said.plan === 'installment' ? 'Part now, the rest later' : said.plan === 'full' ? 'Full fee' : ''], ['Learner’s number', said.studentPhone], ['Payment', s.status === 'paid' ? 'Paid' : s.status === 'partially_paid' ? 'Part paid' : ''], ['They wrote', said.cleanNotes.replace(/\[[^\]]*\]/g, '').trim()]]),
        proof: proof.receiptUrl || proof.transferReference ? { ...proof, receiptUrl: proof.receiptUrl || null } : null, at: s.created_at, raw: s,
    };
}

function schoolRow(s: any): Row {
    return {
        id: s.id, kind: 'school', stage: 'ready', name: s.name, who: s.contact_person || '', phone: s.phone || '', email: s.email || '',
        joining: 'Wants to be a partner school',
        facts: facts([['Classes', s.school_type === 'Both' ? 'Primary and secondary' : s.school_type], ['Address', s.address], ['Where', [s.lga, s.city, s.state].filter(Boolean).join(', ')], ['Learners', s.student_count], ['Interested in', Array.isArray(s.program_interest) ? s.program_interest.join(', ') : s.program_interest]]),
        proof: null, at: s.created_at, raw: s,
    };
}

export default function ApprovalsPage() {
    const { profile, loading: authLoading } = useAuth();
    const [show, setShow] = useState<'all' | Kind>('all');
    const [students, setStudents] = useState<any[]>([]);
    const [schools, setSchools] = useState<any[]>([]);
    const [prospective, setProspective] = useState<any[]>([]);
    const [proofById, setProofById] = useState<Record<string, ReturnType<typeof resolveProspectProofDisplay>>>({});
    const [programmeFilter, setProgrammeFilter] = useState('all');
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [acting, setActing] = useState<string | null>(null);
    const [actingError, setActingError] = useState<string | null>(null);
    const [askDelete, setAskDelete] = useState<Row | null>(null);
    const [credentials, setCredentials] = useState<{
        email: string;
        password: string;
        name: string;
        student?: { email: string; password?: string | null } | null;
        parent?: { email: string; password?: string | null } | null;
        resendType?: 'student' | 'school' | 'prospect';
        resendId?: string;
    } | null>(null);
    const [resendingActivation, setResendingActivation] = useState(false);

    // Manual (offline / physical) payment → admit flow
    const [payModal, setPayModal] = useState<any | null>(null);
    const [payAmount, setPayAmount] = useState('');
    const [payMethod, setPayMethod] = useState('cash');
    const [payRef, setPayRef] = useState('');
    const [payFile, setPayFile] = useState<File | null>(null);
    const [paying, setPaying] = useState(false);
    const [removing, setRemoving] = useState<string | null>(null);

    const isStaff = profile?.role === 'admin' || profile?.role === 'teacher';

    useEffect(() => {
        if (authLoading || !profile || !isStaff) return;
        let cancelled = false;

        async function load() {
            setLoading(true);
            setError(null);
            try {
                const supabase = createClient();
                const [studRes, schRes, prosRes] = await Promise.allSettled([
                    allRows(supabase.from('students').select('*').eq('status', 'pending').neq('is_deleted', true).order('created_at', { ascending: true })),
                    supabase.from('schools').select('*').eq('status', 'pending').neq('is_deleted', true).order('created_at', { ascending: true }),
                    supabase.from('prospective_students').select('*').neq('is_deleted', true).eq('is_active', false).not('status', 'in', '(converted,rejected,enquiry)').order('created_at', { ascending: true }),
                ]);
                if (!cancelled) {
                    // Part of a list must never look like the whole of it.
                    if ([studRes, schRes, prosRes].some((r) => r.status === 'rejected' || r.value.error)) setError('Some of this list could not be loaded. Open the page again before you decide that nobody is waiting.');
                    setStudents(studRes.status === 'fulfilled' ? (studRes.value.data ?? []) : []);
                    setSchools(schRes.status === 'fulfilled' ? (schRes.value.data ?? []) : []);
                    const prospectRows = prosRes.status === 'fulfilled' ? (prosRes.value.data ?? []) : [];
                    const filtered = prospectRows.filter(isSpecialProgrammeProspect);
                    setProspective(filtered);

                    // The transfers these families told us about, by learner.
                    const { data: transfers } = await allRows<any>(supabase
                        .from('payment_transactions')
                        .select('id, transaction_reference, payment_gateway_response')
                        .eq('payment_method', 'bank_transfer')
                        .in('payment_status', ['pending', 'processing', 'submitted']));
                    const found: Record<string, Proof> = {};
                    for (const tx of transfers ?? []) {
                        const meta = (tx.payment_gateway_response || {}) as Record<string, unknown>;
                        const id = meta.prospect_id || (meta.payment_type === 'registration' ? meta.student_id : null);
                        if (typeof id === 'string') found[id] = resolveProspectProofDisplay(null, meta, tx.transaction_reference);
                    }
                    if (!cancelled) setProofById(found);
                }
            } catch (e: any) {
                if (!cancelled) setError('This list could not be loaded. Open the page again.');
                console.error('[approvals]', e);
            } finally {
                if (!cancelled) setLoading(false);
            }
        }
        load();
        return () => { cancelled = true; };
    }, [profile?.id, isStaff, authLoading]); // eslint-disable-line

    const handleResendActivation = async () => {
        if (!credentials?.resendType || !credentials?.resendId) return;
        setResendingActivation(true);
        try {
            const res = await fetch('/api/approvals/resend-activation', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ type: credentials.resendType, id: credentials.resendId }),
            });
            const json = await res.json();
            if (!res.ok || !json.success) throw new Error(json.error || 'Resend failed');
            toast.success(json.message || 'Activation email resent.');
        } catch (e: any) {
            toast.error(e.message ?? 'Could not resend activation email.');
        } finally {
            setResendingActivation(false);
        }
    };

    const handleStudent = async (id: string, action: 'approved' | 'rejected', payment?: Record<string, unknown>) => {
        setActing(id); setActingError(null);
        try {
            const student = students.find(s => s.id === id);
            const res = await fetch('/api/approvals/students', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ id, action, payment }),
            });
            const json = await res.json();
            if (!res.ok) throw new Error(json.error || 'Action failed');
            toast.success(action === 'approved' ? `${student?.full_name ?? 'The learner'} is added. The login goes to the parent's email.` : 'Turned down.');
            setStudents(prev => prev.filter(s => s.id !== id));
            if (action === 'approved' && json.credentials?.password) {
                setCredentials({ ...json.credentials, name: student?.full_name ?? 'Student', resendType: 'student', resendId: id });
            }
        } catch (e: any) {
            if (payment) throw e;
            setActingError(e.message ?? 'That did not work. Please try again.');
        } finally {
            setActing(null);
        }
    };

    const handleSchool = async (id: string, action: 'approved' | 'rejected') => {
        setActing(id); setActingError(null);
        try {
            const school = schools.find(s => s.id === id);
            const res = await fetch('/api/approvals/schools', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ id, action }),
            });
            const json = await res.json();
            if (!res.ok) throw new Error(json.error || 'Action failed');
            setSchools(prev => prev.filter(s => s.id !== id));
            if (action === 'approved') {
                if (json.credentials) {
                    setCredentials({ ...json.credentials, name: school?.name ?? 'School', resendType: 'school', resendId: id });
                }
                if (json.warning) toast.warning(`${school?.name ?? 'The school'} is approved, but it has no email, so it has no login yet. Add an email on the Schools page.`);
                else toast.success(json.message || 'School approved.');
            } else toast.success('Turned down.');
        } catch (e: any) {
            setActingError(e.message ?? 'Action failed. Please try again.');
        } finally {
            setActing(null);
        }
    };

    const handleProspective = async (id: string, action: 'approved' | 'rejected') => {
        setActing(id); setActingError(null);
        try {
            const prospect = prospective.find(s => s.id === id);
            const res = await fetch('/api/approvals/prospective', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ id, action }),
            });
            const json = await res.json();
            if (!res.ok) throw new Error(json.error || 'Action failed');
            setProspective(prev => prev.filter(s => s.id !== id));
            if (action === 'approved' && json.credentials) {
                setCredentials({
                    email: json.credentials.student?.email || '',
                    password: json.credentials.student?.password || '',
                    name: prospect?.full_name ?? 'Learner',
                    parent: json.credentials.parent,
                    student: json.credentials.student,
                    resendType: 'prospect',
                    resendId: id,
                });
            }
            toast.success(action === 'approved' ? json.message || 'Approved.' : 'Turned down.');
        } catch (e: any) {
            setActingError(e.message ?? 'Action failed. Please try again.');
        } finally {
            setActing(null);
        }
    };

    // Record a PHYSICAL/offline payment (upload evidence) and admit the student in one step.
    const recordManualPayment = async () => {
        if (!payModal) return;
        if (!payFile) { toast.error('Add a photo of the receipt first.'); return; }
        const amt = Number(payAmount.replace(/,/g, ''));
        if (!Number.isFinite(amt) || amt <= 0) { toast.error('Type the amount that was paid.'); return; }
        setPaying(true);
        try {
            // 1. Upload the evidence to R2.
            const fd = new FormData();
            fd.append('file', payFile);
            const upRes = await fetch('/api/files/upload', { method: 'POST', body: fd });
            const upJson = await upRes.json();
            if (!upRes.ok || !upJson.success) throw new Error(upJson.error || upJson.message || 'Evidence upload failed');
            const evidenceUrl = upJson.data?.public_url;
            if (!evidenceUrl) throw new Error('Upload did not return a file URL — try again.');

            // 2. Save the payment and add the learner.
            if (payModal.kind === 'student') {
                await handleStudent(payModal.id, 'approved', { amount: amt, method: payMethod, reference: payRef.trim(), evidenceUrl });
                setPayModal(null); setPayAmount(''); setPayRef(''); setPayFile(null); setPayMethod('cash');
                return;
            }
            const res = await fetch('/api/summer-school/manual-payment', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ prospectId: payModal.id, amount: amt, method: payMethod, reference: payRef.trim(), evidenceUrl }),
            });
            const json = await res.json();
            if (!res.ok) throw new Error(json.error || 'Failed to record payment');

            setProspective(prev => prev.filter(p => p.id !== payModal.id));
            toast.success(`The payment is saved and ${payModal.name} is added. The login goes to the parent's email.`);
            setPayModal(null); setPayAmount(''); setPayRef(''); setPayFile(null); setPayMethod('cash');
        } catch (e: any) {
            toast.error(e.message || 'Failed to record payment.');
        } finally {
            setPaying(false);
        }
    };

    // Full CRUD removal of an unwanted / duplicate / failed entry.
    // Summer prospects → HARD CASCADE delete (row + any account it created).
    // Pending students/schools (no account yet) → soft retire from the queue.
    const removeEntry = async (kind: 'students' | 'schools' | 'prospective', id: string, label: string) => {
        const hard = kind === 'prospective';
        setRemoving(id); setActingError(null);
        try {
            if (hard) {
                const res = await fetch(`/api/summer-school/prospect/${id}`, { method: 'DELETE' });
                const json = await res.json().catch(() => ({}));
                if (!res.ok) throw new Error(json.error || 'Delete failed');
                setProspective(prev => prev.filter(s => s.id !== id));
                toast.success(`${label} is deleted.`);
            } else {
                const supabase = createClient();
                const table = kind === 'students' ? 'students' : 'schools';
                const { error } = await supabase
                    .from(table)
                    .update({ is_deleted: true, is_active: false, updated_at: new Date().toISOString() })
                    .eq('id', id);
                if (error) throw new Error(error.message);
                if (kind === 'students') setStudents(prev => prev.filter(s => s.id !== id));
                else setSchools(prev => prev.filter(s => s.id !== id));
                toast.success(`${label} is taken off this list.`);
            }
        } catch (e: any) {
            setActingError(`${label} could not be removed: ${e.message}`);
        } finally {
            setRemoving(null);
        }
    };

    if (authLoading || loading) return (
        <div className="min-h-screen bg-background mobile-page-root" aria-busy="true">
            <div className="mx-auto max-w-4xl space-y-4 px-4 py-8">
                <div className="h-9 w-56 animate-pulse rounded-lg bg-muted" />
                {[1, 2, 3].map((i) => <div key={i} className="h-32 animate-pulse rounded-2xl bg-muted" />)}
            </div>
        </div>
    );

    if (!isStaff) return (
        <div className="flex min-h-screen items-center justify-center bg-background p-6 mobile-page-root">
            <p className="text-muted-foreground">Only the office and teachers use this page.</p>
        </div>
    );

    const isAdmin = profile?.role === 'admin';
    const rows: Row[] = [
        ...students.map((s) => studentRow(s, proofById[s.id])),
        ...prospective.map((s) => prospectRow(s, proofById[s.id])),
        ...(isAdmin ? schools.map(schoolRow) : []),
    ];
    const programmes = Array.from(new Set(prospective.map(prospectProgrammeLabel))).sort((a, b) => a.localeCompare(b));
    const visible = rows.filter((r) => (show === 'all' || r.kind === show) && (show !== 'prospect' || programmeFilter === 'all' || r.joining === programmeFilter));
    const count = (kind: Kind) => rows.filter((r) => r.kind === kind).length;
    const tabs = ([['all', 'Everyone', rows.length], ['student', 'Term classes', count('student')], ['prospect', 'Special programme', count('prospect')], ['school', 'Schools', count('school')]] as Array<['all' | Kind, string, number]>)
        .filter(([key, , n]) => key === 'all' || n > 0);
    const groups: Array<{ stage: Stage; title: string; note: string; list: Row[] }> = [
        { stage: 'check' as const, title: 'Check the money', note: 'They sent a bank transfer. Look for it in the bank, then add the learner.' },
        { stage: 'ready' as const, title: 'Ready for your answer', note: 'Nothing is missing. Read the details and answer.' },
        { stage: 'unpaid' as const, title: 'Not paid yet', note: 'They filled the form but no payment has reached us.' },
    ].map((g) => ({ ...g, list: visible.filter((r) => r.stage === g.stage).sort((a, b) => a.at.localeCompare(b.at)) })).filter((g) => g.list.length > 0);

    const act = (row: Row, action: 'approved' | 'rejected') => row.kind === 'student' ? handleStudent(row.id, action) : row.kind === 'school' ? handleSchool(row.id, action) : handleProspective(row.id, action);
    const openPayment = (row: Row) => { setPayModal(row); setPayAmount(''); setPayRef(''); setPayFile(null); setPayMethod('cash'); };
    const primary = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-emerald-700 px-5 text-sm font-bold text-white hover:bg-emerald-800 disabled:opacity-50';
    const plain = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-border bg-background px-4 text-sm font-semibold text-foreground hover:bg-muted';
    const item = 'flex min-h-11 w-full items-center px-4 text-left text-sm font-medium';

    return (
        <div className="min-h-screen bg-background text-foreground mobile-page-root">
            <div className="mx-auto max-w-4xl space-y-6 px-4 py-6 sm:px-6">
                <header>
                    <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">New people waiting</h1>
                    <p className="mt-1 text-sm text-muted-foreground">Learners and schools who registered on the website. Families who pay online are added by themselves.</p>
                </header>

                {[error, actingError].filter(Boolean).map((words) => (
                    <div key={words} role="alert" className="flex items-start justify-between gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm font-medium text-rose-700 dark:text-rose-300">
                        <p>{words}</p>
                        <button onClick={() => { setError(null); setActingError(null); }} className="min-h-6 shrink-0 font-bold underline underline-offset-2">Close</button>
                    </div>
                ))}

                {tabs.length > 2 && (
                    <div className="flex flex-wrap gap-2" role="group" aria-label="Show">
                        {tabs.map(([key, label, n]) => (
                            <button key={key} onClick={() => setShow(key)} aria-pressed={show === key}
                                className={`min-h-11 whitespace-nowrap rounded-full border px-4 text-sm font-semibold ${show === key ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-foreground'}`}>
                                {label} {n}
                            </button>
                        ))}
                    </div>
                )}
                {show === 'prospect' && programmes.length > 1 && (
                    <select value={programmeFilter} onChange={(e) => setProgrammeFilter(e.target.value)} aria-label="Which special programme" className={boxLook()}>
                        <option value="all">Every special programme</option>
                        {programmes.map((p) => <option key={p} value={p}>{p}</option>)}
                    </select>
                )}

                {rows.length === 0 && !error && (
                    <div className="rounded-2xl border border-border bg-card p-8 text-center">
                        <p className="text-lg font-bold">Nobody is waiting</p>
                        <p className="mt-1 text-sm text-muted-foreground">New registrations from the website will show here.</p>
                    </div>
                )}

                {groups.map((g) => (
                    <section key={g.stage} className="space-y-3">
                        <div>
                            <h2 className="text-lg font-bold">{g.title} <span className="font-semibold text-muted-foreground">{g.list.length}</span></h2>
                            <p className="text-sm text-muted-foreground">{g.note}</p>
                        </div>
                        <ul className="space-y-3">
                            {g.list.map((row) => {
                                const busy = acting === row.id || removing === row.id;
                                const chat = row.phone ? manualWhatsAppUrl(row.phone, row.stage === 'unpaid' ? `Good day${row.who ? ` ${row.who}` : ''}. Thank you for registering ${row.name} with Rillcod. We have not received the payment yet. Do you need any help with it?` : '') : '';
                                const moneyIsOffice = row.kind === 'student' && row.stage !== 'ready' && !isAdmin;
                                return (
                                    <li key={`${row.kind}-${row.id}`} className={`rounded-2xl border border-l-4 border-border bg-card p-4 shadow-sm sm:p-5 ${g.stage === 'check' ? 'border-l-amber-500' : g.stage === 'ready' ? 'border-l-emerald-500' : 'border-l-slate-400'}`}>
                                        <div className="flex items-start justify-between gap-3">
                                            <div className="min-w-0">
                                                <h3 className="text-base font-bold">{row.name}</h3>
                                                <p className="text-sm font-medium text-foreground">{row.joining}</p>
                                                <p className="text-sm text-muted-foreground">{row.who ? `${row.who}, ` : ''}sent on {day(row.at)}</p>
                                            </div>
                                            <MoreMenu label="More" className="min-h-11 shrink-0 rounded-xl border border-border px-3 text-sm font-semibold">
                                                {row.email && <button type="button" className={item} onClick={() => { void navigator.clipboard?.writeText(row.email); toast.success('Email copied'); }}>Copy the email</button>}
                                                {row.phone && <button type="button" className={item} onClick={() => { void navigator.clipboard?.writeText(row.phone); toast.success('Number copied'); }}>Copy the number</button>}
                                                <button type="button" className={item} onClick={() => { if (confirm(row.kind === 'school' ? `Say no to ${row.name}? If we have their email, they are told.` : `Say no to ${row.name}? They will leave this list and no account is made.`)) void act(row, 'rejected'); }}>Say no</button>
                                                <button type="button" className={`${item} text-rose-600 dark:text-rose-400`} onClick={() => setAskDelete(row)}>{row.kind === 'prospect' ? 'Delete for good' : 'Remove, it is a mistake'}</button>
                                            </MoreMenu>
                                        </div>

                                        {(row.proof?.receiptUrl || row.proof?.transferReference || row.proof?.amountCharged) && row.stage === 'check' && (
                                            <div className="mt-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm">
                                                {row.proof.amountCharged ? <p>They say they sent <strong>{naira(row.proof.amountCharged)}</strong>{row.proof.balanceDue ? `, with ${naira(row.proof.balanceDue)} still to pay` : ''}.</p> : null}
                                                {(row.proof.transferReference || row.proof.transactionReference) && <p>Reference or sender: <strong className="break-all">{row.proof.transferReference || row.proof.transactionReference}</strong></p>}
                                                {row.proof.receiptUrl && (
                                                    <a href={row.proof.receiptUrl} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex min-h-11 items-center gap-3 font-semibold text-primary underline underline-offset-2">
                                                        {!isPdfProofUrl(row.proof.receiptUrl) && <img src={row.proof.receiptUrl} alt="" className="h-14 w-14 rounded-lg border border-border object-cover" onError={(e) => { e.currentTarget.style.display = 'none'; }} />}
                                                        Open the receipt
                                                    </a>
                                                )}
                                            </div>
                                        )}

                                        {row.facts.length > 0 && (
                                            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-3">
                                                {row.facts.map(([k, v]) => <div key={k} className="min-w-0"><dt className="text-muted-foreground">{k}</dt><dd className="break-words font-medium">{v}</dd></div>)}
                                            </dl>
                                        )}
                                        {!row.email && !row.phone && <p className="mt-3 text-sm font-medium text-amber-700 dark:text-amber-400">There is no phone or email. {row.kind === 'school' ? 'Add them on the Schools page first, so the school can get its login.' : 'Nobody can be told.'}</p>}

                                        <div className="mt-4 flex flex-wrap gap-2">
                                            {row.stage === 'unpaid' && !moneyIsOffice && <button type="button" onClick={() => openPayment(row)} disabled={busy} className={primary}>They paid another way</button>}
                                            {row.stage !== 'unpaid' && !moneyIsOffice && !(row.kind === 'school' && !row.email) && (
                                                <button type="button" onClick={() => void act(row, 'approved')} disabled={busy} className={primary}>
                                                    {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                                                    {row.kind === 'school' ? 'Accept this school' : row.stage === 'check' ? 'The money is in. Add the learner' : 'Add the learner'}
                                                </button>
                                            )}
                                            {row.kind === 'school' && !row.email && <Link href="/dashboard/schools" className={plain}>Add their contact</Link>}
                                            {row.kind === 'school' && !row.email && <button type="button" onClick={() => { if (confirm(`Accept ${row.name} without a login? You can add an email later.`)) void act(row, 'approved'); }} disabled={busy} className={plain}>Accept without a login</button>}
                                            {chat && <a href={chat} target="_blank" rel="noopener noreferrer" className={plain}>WhatsApp</a>}
                                            {row.phone && <a href={`tel:${row.phone}`} className={plain}>Call</a>}
                                            {row.email && !row.phone && <a href={`mailto:${row.email}`} className={plain}>Email</a>}
                                        </div>
                                        {moneyIsOffice && <p className="mt-2 text-sm text-muted-foreground">The office confirms the payment, then the learner is added.</p>}
                                    </li>
                                );
                            })}
                        </ul>
                    </section>
                ))}
            </div>

            <Modal isOpen={Boolean(askDelete)} onClose={() => setAskDelete(null)} title={askDelete ? `Remove ${askDelete.name}?` : ''} size="sm"
                footer={<div className="flex gap-2">
                    <button type="button" onClick={() => setAskDelete(null)} className={`${plain} flex-1`}>Keep</button>
                    <button type="button" onClick={() => { const r = askDelete!; setAskDelete(null); void removeEntry(r.kind === 'student' ? 'students' : r.kind === 'school' ? 'schools' : 'prospective', r.id, r.name); }} className="min-h-11 flex-1 rounded-xl bg-rose-700 px-4 text-sm font-bold text-white hover:bg-rose-800">{askDelete?.kind === 'prospect' ? 'Delete for good' : 'Remove'}</button>
                </div>}>
                <p className="text-sm text-foreground">
                    {askDelete?.kind === 'prospect'
                        ? 'This deletes the registration and any account that was made from it. It cannot be brought back.'
                        : 'This takes it off the list, for example when somebody registered twice. No message is sent.'}
                </p>
            </Modal>

            <Modal isOpen={Boolean(payModal)} onClose={() => { if (!paying) setPayModal(null); }} title={payModal ? `${payModal.name} paid another way` : ''} size="md"
                footer={<button type="button" onClick={() => void recordManualPayment()} disabled={paying} className={`${primary} min-h-12 w-full`}>{paying && <Loader2 className="h-4 w-4 animate-spin" />} {paying ? 'Saving…' : 'Save the payment and add the learner'}</button>}>
                <div className="space-y-4">
                    <Choices label="How did they pay?" name="pay" value={payMethod} onChange={setPayMethod}
                        options={[{ value: 'cash', label: 'Cash' }, { value: 'bank_transfer', label: 'Bank transfer' }, { value: 'pos', label: 'POS' }, { value: 'cheque', label: 'Cheque' }]} />
                    <Field label="How much? (₦)">
                        <input inputMode="numeric" value={payAmount} onChange={(e) => setPayAmount(e.target.value.replace(/[^\d,]/g, ''))} className={boxLook()} />
                    </Field>
                    <Field label="Photo of the receipt" hint={payFile ? payFile.name : 'A receipt, bank alert or signed note. Photo or PDF.'}>
                        <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(e) => setPayFile(e.target.files?.[0] ?? null)}
                            className="block w-full rounded-xl border border-border bg-background p-2 text-sm text-foreground file:mr-3 file:min-h-10 file:rounded-lg file:border-0 file:bg-primary file:px-4 file:text-sm file:font-semibold file:text-primary-foreground" />
                    </Field>
                    <Field label="Reference" optional>
                        <input value={payRef} onChange={(e) => setPayRef(e.target.value)} className={boxLook()} />
                    </Field>
                </div>
            </Modal>

            <Modal isOpen={Boolean(credentials)} onClose={() => setCredentials(null)} title={credentials ? `${credentials.name}'s login` : ''} size="md">
                {credentials && (
                    <div className="space-y-4">
                        <p className="text-sm text-muted-foreground">We also sent this by email. They can change the password after signing in.</p>
                        {(credentials.student || credentials.parent
                            ? [['Learner', credentials.student] as const, ['Parent', credentials.parent] as const].filter(([, one]) => one?.email)
                            : [['Login', { email: credentials.email, password: credentials.password }] as const]
                        ).map(([who, one]) => (
                            <dl key={who} className="space-y-1 rounded-xl border border-border bg-muted/30 p-4 text-sm">
                                <dt className="font-bold">{who}</dt>
                                <dd className="break-all">Email: <span className="select-all font-semibold">{one!.email}</span></dd>
                                <dd className="break-all">Password: <span className="select-all font-semibold">{one!.password || 'the one they already use'}</span></dd>
                            </dl>
                        ))}
                        <div className="flex flex-wrap gap-2">
                            <button type="button" className={`${primary} flex-1`} onClick={() => {
                                const line = (who: string, one?: { email: string; password?: string | null } | null) => one?.email ? `${who}\nEmail: ${one.email}\nPassword: ${one.password || 'the one you already use'}\n` : '';
                                const words = credentials.student || credentials.parent ? line('Learner', credentials.student) + line('Parent', credentials.parent) : line('Login', credentials);
                                void navigator.clipboard?.writeText(`Rillcod login for ${credentials.name}\n\n${words}`);
                                toast.success('Copied');
                            }}>Copy</button>
                            {credentials.resendType && credentials.resendId && (
                                <button type="button" onClick={() => void handleResendActivation()} disabled={resendingActivation} className={`${plain} flex-1 disabled:opacity-50`}>{resendingActivation ? 'Sending…' : 'Send the email again'}</button>
                            )}
                        </div>
                    </div>
                )}
            </Modal>
        </div>
    );
}
