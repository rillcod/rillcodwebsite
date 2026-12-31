// @refresh reset
'use client';

import { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useAuth } from '@/contexts/auth-context';
import { createClient } from '@/lib/supabase/client';
import { fetchSubmissionsForGrading, fetchStudentGrades } from '@/services/dashboard.service';
import {
    ClipboardDocumentCheckIcon, CheckCircleIcon, ClockIcon, ChartBarIcon, ExclamationTriangleIcon,
    MagnifyingGlassIcon, PencilSquareIcon, CalendarIcon, DocumentTextIcon, StarIcon,
    AcademicCapIcon, TrophyIcon, BoltIcon, FireIcon, ChevronDownIcon, ChevronUpIcon,
    ArrowsUpDownIcon, SparklesIcon
} from '@/lib/icons';
import { MarkingDesk } from '@/components/grading/MarkingDesk';
import { LearnerReportFlowStrip } from '@/components/reports/LearnerReportFlowStrip';
import { withTimeoutOrThrow } from '@/lib/async-timeout';
import { liveAcademicSession } from '@/lib/reports/academic-period';
import { AcademicSessionScopeStrip, formatClassRowOptionLabel } from '@/components/reports/ReportSessionContextBanner';
import {
  classSessionFromTerms,
  liveSessionLike,
} from '@/lib/reports/session-scope';
import { learnerSubmissionLabel, learnerSubmissionState, staffSubmissionLabel } from '@/lib/assignments/learner-state';
import { getWAECGrade } from '@/lib/grading';
import { MyScoresByTerm } from '@/components/analytics/MyScoresByTerm';
import { openOfficialOfficePrintable } from '@/lib/reports/office-printables';
import { SubmissionAttachmentCard } from '@/components/submissions/SubmissionAttachmentCard';

function pctInfo(grade: number, max: number) {
    const pct = Math.round((grade / max) * 100);
    const waec = getWAECGrade(pct);
    const letter = waec.code;
    const label = waec.label;
    const color = pct >= 65 ? 'emerald' : pct >= 50 ? 'amber' : pct >= 40 ? 'orange' : 'rose';
    return { pct, letter, color, label, waec };
}

// WAEC-aligned quick grades (A1 → F9)
function colorClass(color: string, variant: 'text' | 'bg' | 'border' | 'ring') {
    const map: Record<string, Record<string, string>> = {
        emerald: { text: 'text-emerald-600 dark:text-emerald-400', bg: 'bg-emerald-500', border: 'border-emerald-500', ring: 'ring-emerald-500' },
        blue: { text: 'text-primary', bg: 'bg-primary', border: 'border-primary', ring: 'ring-primary' },
        amber: { text: 'text-amber-600 dark:text-amber-400', bg: 'bg-amber-500', border: 'border-amber-500', ring: 'ring-amber-500' },
        orange: { text: 'text-primary', bg: 'bg-primary', border: 'border-primary', ring: 'ring-primary' },
        rose: { text: 'text-rose-600 dark:text-rose-400', bg: 'bg-rose-500', border: 'border-rose-500', ring: 'ring-rose-500' },
    };
    return map[color]?.[variant] ?? '';
}

// ─── Status badge ─────────────────────────────────────────────
function Badge({ status, learner = false }: { status: string; learner?: boolean }) {
    const map: Record<string, string> = {
        graded: 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 border-emerald-500/30',
        submitted: 'bg-primary/20    text-primary    border-primary/30',
        late: 'bg-amber-500/20   text-amber-600 dark:text-amber-400   border-amber-500/30',
        missing: 'bg-rose-500/20    text-rose-600 dark:text-rose-400    border-rose-500/30',
    };
    return (
        <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold border whitespace-nowrap ${map[status] ?? 'bg-muted text-muted-foreground border-border'}`}>
            {learner ? learnerSubmissionLabel(status) : staffSubmissionLabel(status)}
        </span>
    );
}

// ─── Grade Ring ───────────────────────────────────────────────
function GradeRing({ pct, letter, color, size = 'md' }: { pct: number; letter: string; color: string; size?: 'sm' | 'md' | 'lg' }) {
    const r = size === 'lg' ? 44 : size === 'md' ? 32 : 22;
    const strokeW = size === 'lg' ? 5 : 4;
    const circ = 2 * Math.PI * r;
    const dash = (pct / 100) * circ;
    const textSize = size === 'lg' ? 'text-2xl' : size === 'md' ? 'text-base' : 'text-xs';
    const boxSize = size === 'lg' ? 'w-28 h-28' : size === 'md' ? 'w-20 h-20' : 'w-14 h-14';

    return (
        <div className={`relative ${boxSize} flex items-center justify-center flex-shrink-0`}>
            <svg className="absolute inset-0 -rotate-90" viewBox={`0 0 ${(r + strokeW) * 2} ${(r + strokeW) * 2}`}>
                <circle cx={r + strokeW} cy={r + strokeW} r={r} fill="none" strokeWidth={strokeW} stroke="rgba(255,255,255,0.06)" />
                <circle cx={r + strokeW} cy={r + strokeW} r={r} fill="none" strokeWidth={strokeW}
                    stroke={color === 'emerald' ? '#10b981' : color === 'amber' ? '#f59e0b' : color === 'blue' ? '#3b82f6' : color === 'orange' ? '#f97316' : '#f43f5e'}
                    strokeDasharray={`${dash} ${circ}`} strokeLinecap="round" />
            </svg>
            <span className={`${textSize} font-black ${colorClass(color, 'text')}`}>{letter}</span>
        </div>
    );
}

// ─── Grade Modal ──────────────────────────────────────────────
// ─── Distribution Bar ─────────────────────────────────────────
function DistBar({ items }: { items: any[] }) {
    const graded = items.filter(s => s.grade != null && s.assignments?.max_points);
    if (!graded.length) return null;
    const total = graded.length;
    const inBand = (first: string) => graded.filter(s => pctInfo(s.grade, s.assignments.max_points).letter.startsWith(first)).length;
    const bars: Array<{ label: string; count: number; color: string }> = [
        { label: 'A', count: inBand('A'), color: 'bg-emerald-500' },
        { label: 'B', count: inBand('B'), color: 'bg-emerald-400' },
        { label: 'C', count: inBand('C'), color: 'bg-primary' },
        { label: 'D', count: inBand('D'), color: 'bg-amber-500' },
        { label: 'E', count: inBand('E'), color: 'bg-amber-600' },
        { label: 'F', count: inBand('F'), color: 'bg-rose-500' },
    ].filter(b => b.count > 0);

    return (
        <div className="bg-card/90 backdrop-blur-2xl border border-border/80 rounded-3xl p-4 sm:p-6 shadow-xl">
            <p className="text-xs font-bold text-muted-foreground uppercase tracking-widest mb-4">Grade Distribution · {total} graded</p>
            <div className="flex h-8 rounded-xl overflow-hidden gap-0.5">
                {bars.map(b => (
                    <div key={b.label} title={`${b.label}: ${b.count}`}
                        className={`${b.color} flex items-center justify-center transition-all duration-500`}
                        style={{ width: `${(b.count / total) * 100}%` }}>
                        {b.count / total > 0.1 && <span className="text-foreground text-[10px] font-black">{b.label}</span>}
                    </div>
                ))}
            </div>
            <div className="flex flex-wrap gap-3 mt-3">
                {bars.map(b => (
                    <span key={b.label} className="text-xs text-muted-foreground">
                        <span className="font-bold text-muted-foreground">{b.label}</span> {b.count} ({Math.round((b.count / total) * 100)}%)
                    </span>
                ))}
            </div>
        </div>
    );
}

// ─── Student Achievement Badges ───────────────────────────────
function AchievementBadges({ items }: { items: any[] }) {
    const graded = items.filter(s => s.grade != null && s.assignments?.max_points);
    if (!graded.length) return null;

    const badges: Array<{ icon: typeof TrophyIcon; label: string; desc: string; color: string; earned: boolean }> = [
        {
            icon: TrophyIcon, label: 'Top Scorer',
            desc: 'Scored 90%+ on an assignment',
            color: 'amber',
            earned: graded.some(s => pctInfo(s.grade, s.assignments.max_points).pct >= 90),
        },
        {
            icon: FireIcon, label: 'On a Roll',
            desc: '3+ assignments graded',
            color: 'orange',
            earned: graded.length >= 3,
        },
        {
            icon: StarIcon, label: 'Excellent Work',
            desc: 'Average grade above 80%',
            color: 'emerald',
            earned: graded.reduce((a, s) => a + pctInfo(s.grade, s.assignments.max_points).pct, 0) / graded.length >= 80,
        },
        {
            icon: BoltIcon, label: 'All Submitted',
            desc: 'No missing assignments',
            color: 'blue',
            earned: items.every(s => s.status !== 'missing'),
        },
    ];

    return (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {badges.map(b => (
                <div key={b.label} className={`rounded-xl p-4 border transition-all ${b.earned ? (
                        b.color === 'amber' ? 'bg-amber-500/10 border-amber-500/20' :
                            b.color === 'orange' ? 'bg-primary/10 border-primary/20' :
                                b.color === 'emerald' ? 'bg-emerald-500/10 border-emerald-500/20' :
                                    'bg-primary/10 border-primary/20'
                    ) : 'bg-card shadow-sm border-border opacity-40 grayscale'
                    }`}>
                    <b.icon className={`w-5 h-5 mb-2 ${b.earned ? colorClass(b.color, 'text') : 'text-muted-foreground'}`} />
                    <p className={`text-xs font-black ${b.earned ? 'text-foreground' : 'text-muted-foreground'}`}>{b.label}</p>
                    <p className="text-[10px] text-muted-foreground mt-0.5 leading-tight">{b.desc}</p>
                </div>
            ))}
        </div>
    );
}

// ─── Course Breakdown (student) ────────────────────────────────
function CourseBreakdown({ items }: { items: any[] }) {
    const courses: Record<string, { name: string; grades: number[]; total: number[] }> = {};
    items.forEach(s => {
        const key = s.assignments?.courses?.title ?? 'Unknown Course';
        if (!courses[key]) courses[key] = { name: key, grades: [], total: [] };
        if (s.grade != null && s.assignments?.max_points) {
            courses[key].grades.push(s.grade);
            courses[key].total.push(s.assignments.max_points);
        }
    });

    const list = Object.values(courses).filter(c => c.grades.length > 0).map(c => {
        const avg = Math.round(c.grades.reduce((a, g, i) => a + (g / c.total[i]) * 100, 0) / c.grades.length);
        return { ...c, avg, info: pctInfo(avg, 100) };
    }).sort((a, b) => b.avg - a.avg);

    if (!list.length) return null;
    return (
        <div className="bg-card/90 backdrop-blur-2xl border border-border/80 rounded-3xl p-4 sm:p-6 shadow-xl space-y-4">
            <p className="text-xs font-bold text-muted-foreground uppercase tracking-widest">Course Breakdown</p>
            {list.map(c => (
                <div key={c.name}>
                    <div className="flex items-center justify-between mb-1.5">
                        <span className="text-sm text-muted-foreground font-medium truncate pr-4">{c.name}</span>
                        <span className={`text-sm font-black flex-shrink-0 ${colorClass(c.info.color, 'text')}`}>
                            {c.info.letter} · {c.avg}%
                        </span>
                    </div>
                    <div className="h-2 bg-card shadow-sm rounded-full overflow-hidden">
                        <div className={`h-full rounded-full transition-all duration-700 ${colorClass(c.info.color, 'bg')}`} style={{ width: `${c.avg}%` }} />
                    </div>
                    <p className="text-[10px] text-muted-foreground mt-1">{c.grades.length} graded assignment{c.grades.length !== 1 ? 's' : ''}</p>
                </div>
            ))}
        </div>
    );
}

function exportPDF(
    items: any[],
    isStaff: boolean,
    profile: any,
    context?: { termLabel?: string; className?: string; courseName?: string },
) {
    const esc = (v: unknown) =>
        String(v ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');

    let gradedCount = 0;
    let submittedCount = 0;
    const pcts: number[] = [];

    const rowsHtml = items
        .map((s, idx) => {
            const max = s.assignments?.max_points ?? 100;
            const info = s.grade != null ? pctInfo(s.grade, max) : null;
            if (s.status === 'graded' && info?.pct != null) {
                gradedCount++;
                pcts.push(info.pct);
            } else if (s.status === 'submitted') {
                submittedCount++;
            }
            const statusBg =
                s.status === 'graded' ? '#dcfce7' : s.status === 'submitted' ? '#dbeafe' : '#ffe4e6';
            const statusFg =
                s.status === 'graded' ? '#047857' : s.status === 'submitted' ? '#1d4ed8' : '#be123c';
            const studentGrade = s.portal_users?.grade || s.portal_users?.section_class || '';

            return `
            <tr>
                <td style="text-align:center;font-weight:800;color:#64748b;">${idx + 1}</td>
                ${
                    isStaff
                        ? `<td>
                            <div style="font-weight:800;color:#0f172a;">${esc(s.portal_users?.full_name || '—')}</div>
                            <div style="font-size:9px;color:#64748b;">${esc([studentGrade, s.portal_users?.email].filter(Boolean).join(' · '))}</div>
                        </td>`
                        : ''
                }
                <td>
                    <div style="font-weight:700;color:#0f172a;">${esc(s.assignments?.title || '—')}</div>
                    <div style="font-size:9px;color:#64748b;">${esc(s.assignments?.courses?.title || '')}</div>
                </td>
                <td style="text-align:center;">
                    <span style="display:inline-block;padding:2px 7px;border-radius:4px;font-size:8.5px;font-weight:800;text-transform:uppercase;background:${statusBg};color:${statusFg};">${esc(s.status || 'pending')}</span>
                </td>
                <td style="text-align:center;font-weight:800;">${s.grade != null ? `${esc(s.grade)} / ${esc(max)}` : '—'}</td>
                <td style="text-align:center;font-weight:900;color:${info?.color === 'emerald' ? '#047857' : info?.color === 'amber' ? '#b45309' : '#be123c'};">${info?.pct != null ? `${info.pct}%` : '—'}</td>
                <td style="text-align:center;font-weight:900;color:#4f46e5;">${esc(info?.letter || '—')}</td>
            </tr>`;
        })
        .join('');

    const avgPct = pcts.length > 0 ? Math.round(pcts.reduce((a, b) => a + b, 0) / pcts.length) : null;
    const passCount = pcts.filter((p) => p >= 50).length;
    const passRate = pcts.length > 0 ? Math.round((passCount / pcts.length) * 100) : null;

    openOfficialOfficePrintable({
        title: isStaff ? 'Official Gradebook & Assessment Ledger' : 'Student Academic Grade Record',
        subtitle: 'Verified Assignment, Project & Coursework Marking Register',
        orientation: 'landscape',
        schoolName: profile?.school_name || 'Rillcod Partner Institution',
        metaItems: [
            { label: isStaff ? 'Prepared By' : 'Student', value: profile?.full_name || 'Rillcod User' },
            { label: 'Role', value: String(profile?.role || (isStaff ? 'Instructor' : 'Student')).toUpperCase() },
            { label: 'Academic Term', value: context?.termLabel || 'Active Term Filter' },
            { label: 'Class / Course', value: [context?.className, context?.courseName].filter(Boolean).join(' · ') || 'All Matching Records' },
        ],
        kpis: [
            { label: 'Total Submissions', value: items.length, sub: `${gradedCount} graded · ${submittedCount} awaiting review` },
            { label: 'Average Score', value: avgPct != null ? `${avgPct}%` : '—', tone: avgPct != null && avgPct >= 65 ? 'emerald' : 'indigo' },
            { label: 'Credit / Pass Rate', value: passRate != null ? `${passRate}%` : '—', sub: `${passCount} scored ≥ 50%`, tone: passRate != null && passRate >= 70 ? 'emerald' : 'amber' },
            { label: 'Awaiting Grading', value: submittedCount, tone: submittedCount > 0 ? 'amber' : 'emerald' },
        ],
        headers: [
            { label: '#', align: 'center', width: '34px' },
            ...(isStaff ? [{ label: 'Student & Class' }] : []),
            { label: 'Assignment / Coursework' },
            { label: 'Status', align: 'center', width: '92px' },
            { label: 'Raw Marks', align: 'center', width: '92px' },
            { label: 'Score %', align: 'center', width: '76px' },
            { label: 'WAEC', align: 'center', width: '68px' },
        ],
        rowsHtml,
        emptyMessage: 'No academic submission records match the selected term or class filter.',
        signatories: isStaff
            ? [
                  { role: 'Facilitator / Instructor Signature & Date', name: profile?.full_name },
                  { role: 'Academic Coordinator / Quality Assurance' },
                  { role: 'School Principal / Head of Department Stamp' },
              ]
            : [
                  { role: 'Student / Parent Acknowledgement', name: profile?.full_name },
                  { role: 'Rillcod Academic Registry Verification' },
              ],
    });
}

// ─── Main Page ────────────────────────────────────────────────
export default function GradesPage() {
    const { profile, loading: authLoading } = useAuth();
    const searchParams = useSearchParams();
    const linkedClassId = searchParams.get('class_id') ?? '';
    const linkedCourseId = searchParams.get('course_id') ?? '';
    // One paper to open in Mark work: from a link, or picked in All scores.
    const [paper, setPaper] = useState({ assignmentId: searchParams.get('assignment_id') ?? '', submissionId: searchParams.get('submission_id') ?? '' });

    // Marking comes first; the record of scores is one tap away.
    const [view, setView] = useState<'mark' | 'scores'>(() => (searchParams.get('view') === 'scores' ? 'scores' : 'mark'));
    const [items, setItems] = useState<any[]>([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [search, setSearch] = useState('');
    const [filter, setFilter] = useState('all');
    const [filterProgram, setFilterProgram] = useState('');
    const [filterCourse, setFilterCourse] = useState(linkedCourseId);
    const [programs, setPrograms] = useState<any[]>([]);
    const [allCourses, setAllCourses] = useState<any[]>([]);
    const [teacherClasses, setTeacherClasses] = useState<any[]>([]);
    const [sortBy, setSortBy] = useState<'date' | 'name' | 'grade'>('date');
    const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
    const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
    const [refreshKey, setRefreshKey] = useState(0);
    const [academicTerms, setAcademicTerms] = useState<Array<{
      id: string; academic_year: string; term_label: string; is_current?: boolean;
    }>>([]);
    const [sessionTermId, setSessionTermId] = useState<string>('');
    const [liveTermId, setLiveTermId] = useState<string>('');
    const [filterClass, setFilterClass] = useState<string>(linkedClassId);

    useEffect(() => {
      if (linkedClassId) setFilterClass(linkedClassId);
    }, [linkedClassId]);
    useEffect(() => {
      if (linkedCourseId) setFilterCourse(linkedCourseId);
    }, [linkedCourseId]);

    const role = profile?.role ?? '';
    const isStaff = role === 'admin' || role === 'teacher' || role === 'school';
    const canGrade = role === 'admin' || role === 'teacher';
    const marking = canGrade && view === 'mark';
    const filteredClassSession = useMemo(
      () => classSessionFromTerms(teacherClasses.find((c: any) => c.id === filterClass)?.academic_terms),
      [filterClass, teacherClasses],
    );

    const workingGradeSession = useMemo(() => {
      if (sessionTermId === 'ALL') return liveSessionLike();
      const t = academicTerms.find((row) => row.id === sessionTermId);
      if (!t) return liveSessionLike();
      return { term: t.term_label, period: t.academic_year };
    }, [academicTerms, sessionTermId]);

    // ── Fetch ──────────────────────────────────────────────────
    useEffect(() => {
        // Mark work brings its own papers, so the record of scores waits until it is opened.
        if (authLoading || !profile || marking) return;
        let cancelled = false;
        async function load() {
            setLoading(true); setError(null);
            try {
                const db = createClient();
                const [termsResult, live] = await Promise.all([
                    db.from('academic_terms')
                      .select('id, academic_year, term_label, is_current')
                      .order('academic_year', { ascending: false })
                      .order('term_number', { ascending: false }),
                    Promise.resolve(liveAcademicSession()),
                ]);
                if (termsResult.error) throw new Error(`Academic terms could not be loaded: ${termsResult.error.message}`);
                const termsRows = termsResult.data;
                const terms = (termsRows ?? []) as Array<{ id: string; academic_year: string; term_label: string; is_current?: boolean }>;
                const liveRow = terms.find((t) => t.academic_year === live.periodLabel && t.term_label === live.termLabel)
                  ?? terms.find((t) => t.is_current)
                  ?? terms[0];
                const isAllTerms = sessionTermId === 'ALL';
                const selectedId = isAllTerms ? '' : (sessionTermId || liveRow?.id || '');
                if (!cancelled) {
                    setAcademicTerms(terms);
                    if (liveRow?.id) setLiveTermId(liveRow.id);
                    if (!sessionTermId && liveRow?.id) setSessionTermId(liveRow.id);
                }

                // Work with no term on it still belongs to the learner who did it, so they always see it.
                const includeUntagged = !isStaff || isAllTerms || !selectedId;
                const [subData, progData, courseData, classesRes] = await withTimeoutOrThrow(Promise.all([
                    isStaff
                        ? fetchSubmissionsForGrading({
                            teacherId: role === 'teacher' ? profile?.id : undefined,
                            schoolId: role === 'school' ? profile?.school_id ?? undefined : undefined,
                            schoolName: role === 'school' ? profile?.school_name ?? undefined : undefined,
                            termId: selectedId || null,
                            includeUntagged,
                        })
                        : fetchStudentGrades(profile?.id || '', {
                            termId: selectedId || null,
                            includeUntagged,
                        }),
                    db.from('programs').select('id, name').eq('is_active', true).order('name'),
                    db.from('courses').select('id, title, program_id').eq('is_active', true).order('title'),
                    // The class list is for staff only. Asking for it as a learner is refused, and used to empty their page.
                    !isStaff ? { data: [] } : fetch(profile?.role === 'teacher' ? '/api/classes?mine=true' : '/api/classes', { cache: 'no-store' })
                        .then(async (response) => {
                            const body = await response.json().catch(() => ({}));
                            if (!response.ok) throw new Error(body.error || 'Classes could not be loaded.');
                            return body;
                        }),
                ]), 'Gradebook data is taking longer than expected. Please try again.');
                if (progData.error) throw new Error(`Programmes could not be loaded: ${progData.error.message}`);
                if (courseData.error) throw new Error(`Courses could not be loaded: ${courseData.error.message}`);
                if (!cancelled) {
                    setItems(subData);
                    setPrograms(progData.data ?? []);
                    setAllCourses(courseData.data ?? []);
                    setTeacherClasses(classesRes.data ?? []);
                }
            } catch (e: any) {
                if (!cancelled) {
                    setItems([]);
                    setError(e.message ?? 'Failed to load');
                }
            } finally {
                if (!cancelled) setLoading(false);
            }
        }
        load();
        return () => { cancelled = true; };
    }, [profile?.id, isStaff, authLoading, refreshKey, sessionTermId, marking]); // eslint-disable-line


    // ── Toggle expand ──────────────────────────────────────────
    const toggleExpand = (id: string) => {
        setExpandedIds(prev => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id); else next.add(id);
            return next;
        });
    };

    // Courses for the selected program filter
    const filteredCourseOptions = filterProgram
        ? allCourses.filter(c => c.program_id === filterProgram)
        : allCourses;

    // ── Sort + Filter ──────────────────────────────────────────
    const filtered = useMemo(() => {
        let list = items.filter((s: any) => {
            const title = s.assignments?.title ?? '';
            const student = s.portal_users?.full_name ?? '';
            const matches = (title + student).toLowerCase().includes(search.toLowerCase());
            if (!matches) return false;
            if (filter !== 'all' && s.status !== filter) return false;
            // Programme filter: match via course's program_id
            if (filterProgram) {
                const courseId = s.assignments?.course_id;
                const course = allCourses.find(c => c.id === courseId);
                if (course?.program_id !== filterProgram) return false;
            }
            // Course filter
            if (filterCourse && s.assignments?.course_id !== filterCourse) return false;
            // Class filter
            if (filterClass && s.assignments?.class_id !== filterClass) return false;
            return true;
        });

        list = [...list].sort((a, b) => {
            let va = 0; let vb = 0;
            if (sortBy === 'date') {
                va = new Date(a.submitted_at ?? a.graded_at ?? 0).getTime();
                vb = new Date(b.submitted_at ?? b.graded_at ?? 0).getTime();
            } else if (sortBy === 'grade') {
                const maxA = a.assignments?.max_points ?? 100;
                const maxB = b.assignments?.max_points ?? 100;
                va = a.grade != null ? (a.grade / maxA) * 100 : -1;
                vb = b.grade != null ? (b.grade / maxB) * 100 : -1;
            } else if (sortBy === 'name') {
                const na = isStaff ? (a.portal_users?.full_name ?? '') : (a.assignments?.title ?? '');
                const nb = isStaff ? (b.portal_users?.full_name ?? '') : (b.assignments?.title ?? '');
                return sortDir === 'asc' ? na.localeCompare(nb) : nb.localeCompare(na);
            }
            return sortDir === 'asc' ? va - vb : vb - va;
        });

        return list;
    }, [items, search, filter, filterProgram, filterCourse, filterClass, sortBy, sortDir, isStaff, allCourses]);

    const classById = useMemo(() => {
        const m = new Map<string, any>();
        for (const c of teacherClasses) {
            if (c?.id) m.set(c.id, c);
        }
        return m;
    }, [teacherClasses]);

    // ── Stats ──────────────────────────────────────────────────
    const totalItems = items.length;
    const graded = items.filter(s => learnerSubmissionState(s.status) === 'complete').length;
    const pending = items.filter(s => s.status !== 'late' && learnerSubmissionState(s.status) === 'review').length;
    const lateCount = items.filter(s => s.status === 'late').length;
    const missing = items.filter(s => s.status === 'missing').length;
    const avgPct = (() => {
        const gs = items.filter(s => s.grade != null && s.assignments?.max_points);
        if (!gs.length) return null;
        return Math.round(gs.reduce((a, s) => a + (s.grade / s.assignments.max_points) * 100, 0) / gs.length);
    })();

    const toggleSort = (col: typeof sortBy) => {
        if (sortBy === col) setSortDir(d => d === 'asc' ? 'desc' : 'asc');
        else { setSortBy(col); setSortDir('desc'); }
    };


    // ── Loading skeleton ───────────────────────────────────────
    if (authLoading || (loading && !marking)) return (
        <div className="min-h-screen bg-background text-foreground mobile-page-root">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
                <div className="animate-pulse space-y-2">
                    <div className="h-4 bg-muted rounded w-32" />
                    <div className="h-8 bg-muted rounded w-64" />
                </div>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                    {[1, 2, 3, 4].map(i => <div key={i} className="bg-card shadow-sm border border-border rounded-xl h-28 animate-pulse" />)}
                </div>
                <div className="space-y-3">
                    {[1, 2, 3, 4, 5].map(i => <div key={i} className="bg-card shadow-sm border border-border rounded-xl h-20 animate-pulse" />)}
                </div>
            </div>
        </div>
    );

    if (!profile) return (
        <div className="min-h-screen bg-background flex items-center justify-center mobile-page-root">
            <div className="text-center">
                <ClipboardDocumentCheckIcon className="w-12 h-12 mx-auto text-muted-foreground mb-3" />
                <p className="text-muted-foreground mb-4">Sign in to view grades</p>
                <Link href="/login" className="px-5 py-2 bg-primary text-white rounded-xl text-sm font-bold shadow-lg shadow-primary/20">Sign In</Link>
            </div>
        </div>
    );

    return (
        <div className="min-h-screen bg-background text-foreground mobile-page-root">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">

                {canGrade && (<>
                    <LearnerReportFlowStrip current="grade" compact />
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                        <h1 className="text-2xl font-extrabold sm:text-3xl">Mark work</h1>
                        <div role="group" aria-label="Show" className="grid grid-cols-2 rounded-xl border border-border bg-card p-1">
                            {([['mark', 'To mark'], ['scores', 'All scores']] as const).map(([key, label]) => (
                                <button key={key} type="button" aria-pressed={view === key} onClick={() => { setPaper({ assignmentId: '', submissionId: '' }); setView(key); }}
                                    className={`min-h-11 rounded-lg px-5 text-sm font-bold ${view === key ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}>{label}</button>
                            ))}
                        </div>
                    </div>
                </>)}
                {marking ? <MarkingDesk key={paper.submissionId || paper.assignmentId} classId={linkedClassId} assignmentId={paper.assignmentId} submissionId={paper.submissionId} /> : (<>

                {/* ── Header ────────────────────────────────────── */}
                <div className="flex flex-col sm:flex-row sm:items-end gap-4">
                    <div className="flex-1">
                        <div className={canGrade ? 'hidden' : 'flex items-center gap-2 mb-1'}>
                            <ClipboardDocumentCheckIcon className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                            <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-widest">
                                {isStaff ? 'Scores' : 'My Results'}
                            </span>
                        </div>
                        {!canGrade && <h1 className="text-2xl sm:text-3xl font-extrabold">{isStaff ? 'All scores' : 'My grades'}</h1>}
                        <p className="text-muted-foreground text-sm mt-1">
                            {isStaff ? 'Every assignment and project learners have handed in, with their scores.' : 'Marks and comments for the work you handed in.'}
                            {!isStaff && (
                              <>
                                {' '}
                                <Link href="/dashboard/grades/waec" className="font-bold text-primary hover:underline">
                                  How these grades are calculated
                                </Link>
                              </>
                            )}
                        </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 flex-shrink-0">
                        {items.length > 0 && (
                            <>
                                <button onClick={() => exportPDF(filtered, isStaff, profile)}
                                    className="flex items-center gap-2 px-4 py-2.5 bg-primary hover:bg-primary/90 rounded-xl text-sm font-bold text-primary-foreground transition-all shadow-lg shadow-primary/20">
                                    <DocumentTextIcon className="w-4 h-4" />
                                    <span>Print / Save PDF</span>
                                </button>
                                {isStaff && (
                                    <Link
                                        href={{
                                            pathname: '/dashboard/academic/results',
                                            query: {
                                                ...(filterClass ? { class_id: filterClass } : {}),
                                                ...(filterCourse ? { course_id: filterCourse } : {}),
                                            },
                                        }}
                                        className="flex items-center gap-2 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-500 rounded-xl text-sm font-bold text-white transition-all shadow-lg shadow-indigo-900/20 group"
                                    >
                                        <SparklesIcon className="w-4 h-4 group-hover:scale-110 transition-transform" />
                                        <span className="hidden sm:inline">Prepare results</span>
                                        <span className="sm:hidden">Results</span>
                                    </Link>
                                )}
                            </>
                        )}
                    </div>
                </div>

                {/* ── Error ─────────────────────────────────────── */}
                {error && (
                    <div className="flex items-center gap-3 bg-rose-500/10 border border-rose-500/20 rounded-xl p-4">
                        <ExclamationTriangleIcon className="w-5 h-5 text-rose-600 dark:text-rose-400 flex-shrink-0" />
                        <p className="text-rose-600 dark:text-rose-400 text-sm">{error}</p>
                    </div>
                )}

                {/* ── KPI Cards ──────────────────────────────────── */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                    {[
                        {
                            label: 'Total',
                            value: totalItems,
                            sub: 'assignments',
                            icon: DocumentTextIcon,
                            color: 'orange',
                        },
                        {
                            label: isStaff ? 'Needs Grading' : 'Submitted',
                            value: pending,
                            sub: pending > 0 ? (isStaff ? 'awaiting review' : 'awaiting grade') : 'all clear',
                            icon: ClockIcon,
                            color: pending > 0 ? 'amber' : 'emerald',
                        },
                        {
                            label: 'Graded',
                            value: graded,
                            sub: totalItems > 0 ? `${Math.round((graded / totalItems) * 100)}% complete` : 'none yet',
                            icon: CheckCircleIcon,
                            color: 'emerald',
                        },
                        {
                            label: 'Average',
                            value: avgPct != null ? `${avgPct}%` : '—',
                            sub: avgPct != null ? (avgPct >= 70 ? 'Good standing' : avgPct >= 50 ? 'Needs effort' : 'At risk') : 'no grades yet',
                            icon: ChartBarIcon,
                            color: avgPct == null ? 'orange' : avgPct >= 70 ? 'emerald' : avgPct >= 50 ? 'amber' : 'rose',
                        },
                    ].map(s => (
                        <div key={s.label} className="bg-card shadow-sm border border-border rounded-xl p-4 sm:p-5">
                            <div className="flex items-start justify-between mb-3">
                                <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${s.color === 'orange' ? 'bg-primary/10' :
                                        s.color === 'amber' ? 'bg-amber-500/10' :
                                            s.color === 'emerald' ? 'bg-emerald-500/10' :
                                                'bg-rose-500/10'
                                    }`}>
                                    <s.icon className={`w-4 h-4 ${colorClass(s.color, 'text')}`} />
                                </div>
                                {s.label === 'Graded' && totalItems > 0 && (
                                    <div className="text-xs text-muted-foreground">{Math.round((graded / totalItems) * 100)}%</div>
                                )}
                            </div>
                            <p className={`text-2xl font-extrabold ${colorClass(s.color, 'text')}`}>{s.value}</p>
                            <p className="text-xs text-muted-foreground mt-1">{s.label}</p>
                            <p className="text-[10px] text-muted-foreground mt-0.5 truncate">{s.sub}</p>
                        </div>
                    ))}
                </div>

                {/* ── Distribution (staff) ───────────────────────── */}
                {isStaff && items.some(s => s.grade != null) && <DistBar items={items} />}

                {/* ── Student summary cards ──────────────────────── */}
                {!isStaff && items.length > 0 && (
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                        {/* GPA Card */}
                        <div className="lg:col-span-1 bg-primary/5 border border-primary/20 rounded-xl p-6 flex flex-col items-center justify-center text-center">
                            {avgPct != null ? (
                                <>
                                    <GradeRing pct={avgPct} letter={pctInfo(avgPct, 100).letter} color={pctInfo(avgPct, 100).color} size="lg" />
                                    <p className="text-xs text-muted-foreground uppercase tracking-widest mt-4">Overall Average</p>
                                    <p className="text-muted-foreground text-sm mt-1">{pctInfo(avgPct, 100).label}</p>
                                    <p className="text-2xl font-black text-foreground mt-2">{avgPct}%</p>
                                </>
                            ) : (
                                <>
                                    <SparklesIcon className="w-10 h-10 text-muted-foreground mb-3" />
                                    <p className="text-muted-foreground text-sm">No grades yet</p>
                                </>
                            )}
                        </div>

                        <div className="lg:col-span-2">
                            <CourseBreakdown items={items} />
                        </div>
                    </div>
                )}

                {/* ── Achievement badges (student) ───────────────── */}
                {!isStaff && items.length > 0 && <AchievementBadges items={items} />}
                {!isStaff && profile && <MyScoresByTerm learnerId={profile.id} />}

                {/* ── Filters + Sort ────────────────────────────── */}
                <div className="flex flex-col gap-3">
                    {isStaff && <AcademicSessionScopeStrip
                      purpose="Grades & submissions"
                      workingSession={workingGradeSession}
                      classSession={filteredClassSession}
                      hint="Assignments, CBT, and classwork shown here attach to this academic session — not automatically to the class label in the dropdown."
                    />}

                    {/* 1-Click Status Quick-Filter Pills */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                            {[
                                { key: 'all', label: 'All', count: totalItems, activeCls: 'bg-primary text-white border-primary' },
                                { key: 'submitted', label: isStaff ? 'Needs Grading' : 'Submitted', count: pending, activeCls: 'bg-amber-500 text-black border-amber-500' },
                                { key: 'graded', label: 'Graded', count: graded, activeCls: 'bg-emerald-700 text-white border-emerald-700' },
                                { key: 'late', label: 'Late', count: lateCount, activeCls: 'bg-amber-600 text-black border-amber-600' },
                                { key: 'missing', label: 'Missing', count: missing, activeCls: 'bg-rose-700 text-white border-rose-700' },
                            ].filter(pill => isStaff || pill.key === 'all' || pill.count > 0).map(pill => {
                                const isActive = filter === pill.key;
                                return (
                                    <button
                                        key={pill.key}
                                        type="button"
                                        aria-pressed={isActive}
                                        onClick={() => setFilter(isActive && pill.key !== 'all' ? 'all' : pill.key)}
                                        className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-black uppercase tracking-wider border transition-all ${
                                            isActive
                                                ? pill.activeCls
                                                : 'bg-card text-muted-foreground border-border hover:text-foreground hover:bg-muted/60'
                                        }`}
                                    >
                                        <span>{pill.label}</span>
                                        <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-black ${isActive ? 'bg-black/20 text-current' : 'bg-muted text-muted-foreground'}`}>
                                            {pill.count}
                                        </span>
                                    </button>
                                );
                            })}
                        </div>
                        <div className="flex items-center gap-2">
                            <button onClick={() => toggleSort('date')}
                                className={`px-3 py-2 rounded-xl text-xs font-bold border transition-all flex items-center gap-1 ${sortBy === 'date' ? 'bg-emerald-700 border-emerald-700 text-white' : 'bg-card shadow-sm border-border text-muted-foreground hover:text-foreground'}`}>
                                <ArrowsUpDownIcon className="w-3.5 h-3.5" />
                                <span>Date</span>
                            </button>
                            <button onClick={() => toggleSort('grade')}
                                className={`px-3 py-2 rounded-xl text-xs font-bold border transition-all flex items-center gap-1 ${sortBy === 'grade' ? 'bg-emerald-700 border-emerald-700 text-white' : 'bg-card shadow-sm border-border text-muted-foreground hover:text-foreground'}`}>
                                <ChartBarIcon className="w-3.5 h-3.5" />
                                <span>Grade</span>
                            </button>
                        </div>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center">
                        <div className="sm:min-w-[240px]">
                            <select
                              aria-label="Term"
                              value={sessionTermId}
                              onChange={(e) => setSessionTermId(e.target.value)}
                              className="w-full px-3 py-3 bg-card shadow-sm border border-primary/30 rounded-xl text-sm text-foreground focus:outline-none focus:border-primary cursor-pointer"
                            >
                              <option value="ALL">All terms</option>
                              {academicTerms.map((term) => (
                                <option key={term.id} value={term.id}>
                                  {term.academic_year} · {term.term_label}{term.id === liveTermId ? ' · Current' : ''}
                                </option>
                              ))}
                            </select>
                        </div>
                        <div className="relative flex-1">
                            <MagnifyingGlassIcon className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                            <input aria-label={isStaff ? 'Search assignments or students' : 'Search assignments'} type="text"
                                placeholder={isStaff ? 'Search by assignment or student…' : 'Search assignments…'}
                                value={search} onChange={e => setSearch(e.target.value)}
                                className="w-full pl-10 pr-4 py-3 bg-card shadow-sm border border-border rounded-xl text-sm text-foreground placeholder-muted-foreground focus:outline-none focus:border-emerald-500 transition-colors"
                            />
                        </div>
                        {teacherClasses.length > 0 && (
                            <select aria-label="Filter by class" value={filterClass} onChange={e => setFilterClass(e.target.value)}
                                className="sm:w-48 px-3 py-3 bg-card shadow-sm border border-border rounded-xl text-sm text-foreground focus:outline-none focus:border-emerald-500 cursor-pointer">
                                <option value="">All My Classes</option>
                                {teacherClasses.map((c: any) => (
                                    <option key={c.id} value={c.id}>
                                        {formatClassRowOptionLabel(c)}
                                    </option>
                                ))}
                            </select>
                        )}
                        {isStaff && programs.length > 0 && (
                            <select aria-label="Filter by programme" value={filterProgram}
                                onChange={e => { setFilterProgram(e.target.value); setFilterCourse(''); }}
                                className="sm:w-48 px-3 py-3 bg-card shadow-sm border border-border rounded-xl text-sm text-foreground focus:outline-none focus:border-emerald-500 cursor-pointer">
                                <option value="">All Programmes</option>
                                {programs.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                            </select>
                        )}
                        {filterProgram && filteredCourseOptions.length > 0 && (
                            <select aria-label="Filter by course" value={filterCourse} onChange={e => setFilterCourse(e.target.value)}
                                className="sm:w-48 px-3 py-3 bg-card shadow-sm border border-border rounded-xl text-sm text-foreground focus:outline-none focus:border-emerald-500 cursor-pointer">
                                <option value="">All Courses</option>
                                {filteredCourseOptions.map(c => <option key={c.id} value={c.id}>{c.title}</option>)}
                            </select>
                        )}
                    </div>
                </div>

                {/* Count row */}
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>{filtered.length} of {totalItems} shown</span>
                    {missing > 0 && !isStaff && (
                        <span className="text-rose-600 dark:text-rose-400 font-bold">{missing} missing assignment{missing !== 1 ? 's' : ''}</span>
                    )}
                </div>

                {/* ── Empty state ────────────────────────────────── */}
                {filtered.length === 0 && !error && (
                    <div className="text-center py-20 bg-card shadow-sm border border-border rounded-xl">
                        <ClipboardDocumentCheckIcon className="w-14 h-14 mx-auto text-muted-foreground mb-4" />
                        <p className="text-lg font-semibold text-muted-foreground">{isStaff ? 'No submissions found' : search || filter !== 'all' ? 'Nothing matches' : sessionTermId === 'ALL' ? 'No work handed in yet' : 'No work handed in this term yet'}</p>
                        <p className="text-sm text-muted-foreground mt-1">
                            {search || filter !== 'all' || filterProgram || filterCourse ? 'Try clearing your filters.' : isStaff ? 'No students have submitted yet.' : 'Your marks show here after your teacher marks your work.'}
                        </p>
                        {!isStaff && !search && filter === 'all' && sessionTermId !== 'ALL' && (
                            <button type="button" onClick={() => setSessionTermId('ALL')} className="mt-4 min-h-11 rounded-xl border border-border px-5 text-sm font-bold text-primary">See all terms</button>
                        )}
                        {(search || filter !== 'all' || filterProgram || filterCourse) && (
                            <button onClick={() => { setSearch(''); setFilter('all'); setFilterProgram(''); setFilterCourse(''); }}
                                className="mt-4 px-4 py-2 bg-muted hover:bg-muted rounded-xl text-sm font-bold text-muted-foreground transition-colors">
                                Clear Filters
                            </button>
                        )}
                    </div>
                )}

                {/* ══ STAFF LIST ═══════════════════════════════════ */}
                {isStaff && filtered.length > 0 && (
                    <div className="bg-card shadow-sm border border-border rounded-xl overflow-hidden">
                        {/* Table header (desktop) */}
                        <div className="hidden lg:grid grid-cols-[2fr_2fr_1fr_1fr_80px] gap-4 px-5 py-3 border-b border-border text-xs font-bold text-muted-foreground uppercase tracking-wider">
                            <button onClick={() => toggleSort('name')} className="flex items-center gap-1 hover:text-foreground transition-colors text-left">
                                Student / Assignment <ArrowsUpDownIcon className="w-3 h-3" />
                            </button>
                            <span>Course</span>
                            <span>Status</span>
                            <button onClick={() => toggleSort('grade')} className="flex items-center gap-1 hover:text-foreground transition-colors">
                                Grade <ArrowsUpDownIcon className="w-3 h-3" />
                            </button>
                            <span className="text-right">Action</span>
                        </div>

                        <div className="divide-y divide-white/5">
                            {filtered.map((s: any) => {
                                const max = s.assignments?.max_points ?? 100;
                                const info = s.grade != null ? pctInfo(s.grade, max) : null;
                                const expanded = expandedIds.has(s.id);
                                const rowClass = s.assignments?.class_id ? classById.get(s.assignments.class_id) : null;
                                const needsReview = learnerSubmissionState(s.status) === 'review';

                                return (
                                    <div key={s.id} className={`group transition-colors ${needsReview ? 'bg-amber-500/[0.02] hover:bg-amber-500/[0.05]' : 'hover:bg-white/3'}`}>
                                        {/* Main row */}
                                        <div className="flex items-center gap-3 px-4 sm:px-5 py-3.5">
                                            {/* Avatar */}
                                            <div className="w-9 h-9 rounded-full bg-gradient-to-br from-primary from-primary to-primary flex items-center justify-center text-sm font-black text-foreground flex-shrink-0">
                                                {(s.portal_users?.full_name ?? '?')[0]}
                                            </div>

                                            {/* Info */}
                                            <div className="flex-1 min-w-0">
                                                <div className="flex items-center gap-2 flex-wrap mb-0.5">
                                                    <span className="font-semibold text-foreground text-sm">{s.assignments?.title ?? '—'}</span>
                                                    <Badge status={s.status} />
                                                    {rowClass && (
                                                        <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-primary/10 text-primary border border-primary/20">
                                                            {rowClass.name}
                                                        </span>
                                                    )}
                                                </div>
                                                <p className="text-xs text-muted-foreground truncate">
                                                    <span className="font-bold text-foreground/85">{s.portal_users?.full_name ?? 'Unknown'}</span>
                                                    {s.assignments?.courses?.title ? ` · ${s.assignments.courses.title}` : ''}
                                                </p>
                                                {s.submitted_at && (
                                                    <p className="text-xs text-muted-foreground mt-0.5 hidden sm:flex items-center gap-1">
                                                        <CalendarIcon className="w-3 h-3" />
                                                        {new Date(s.submitted_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
                                                    </p>
                                                )}
                                            </div>

                                            {/* Grade display */}
                                            <div className="flex-shrink-0 text-right mr-1 hidden sm:block">
                                                {info ? (
                                                    <div>
                                                        <span className={`text-lg font-black ${colorClass(info.color, 'text')}`}>{info.letter}</span>
                                                        <p className={`text-xs ${colorClass(info.color, 'text')} opacity-70`}>{s.grade}/{max}</p>
                                                    </div>
                                                ) : (
                                                    <span className="text-muted-foreground text-xs">—</span>
                                                )}
                                            </div>

                                            {/* Expand submission preview (all screens) */}
                                            {(s.submission_text || s.file_url) && (
                                                <button
                                                    type="button"
                                                    onClick={() => toggleExpand(s.id)}
                                                    aria-expanded={expanded}
                                                    title={expanded ? 'Hide student work' : 'Preview student work'}
                                                    className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl border border-border bg-card hover:bg-muted text-xs font-bold text-muted-foreground hover:text-foreground transition-colors flex-shrink-0"
                                                >
                                                    <span className="hidden md:inline">{expanded ? 'Hide Work' : 'Preview'}</span>
                                                    {expanded ? <ChevronUpIcon className="w-4 h-4" /> : <ChevronDownIcon className="w-4 h-4" />}
                                                </button>
                                            )}

                                            {/* Grade button — always visible with accessible label */}
                                            {canGrade ? (
                                                <button
                                                    type="button"
                                                    onClick={() => { setPaper({ assignmentId: s.assignment_id, submissionId: s.id }); setView('mark'); window.scrollTo({ top: 0 }); }}
                                                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-black transition-all flex-shrink-0 ${
                                                        needsReview
                                                            ? 'bg-emerald-700 hover:bg-emerald-800 text-white shadow-sm'
                                                            : 'bg-card hover:bg-muted border border-border text-foreground'
                                                    }`}
                                                    title={info ? 'Change the mark' : 'Mark this work'}
                                                >
                                                    <PencilSquareIcon className="w-4 h-4" />
                                                    <span>{needsReview ? 'Mark' : 'Change mark'}</span>
                                                </button>
                                            ) : (
                                                <div className="w-9" />
                                            )}
                                        </div>

                                        {/* Expandable submission preview */}
                                        {expanded && (s.submission_text || s.file_url) && (
                                            <div className="px-5 pb-4 space-y-2">
                                                {s.submission_text && (
                                                    <div className="bg-card shadow-sm border border-border rounded-xl p-3 max-h-40 overflow-y-auto">
                                                        <p className="text-[10px] font-black text-muted-foreground uppercase tracking-wider mb-1.5">Submitted Student Work</p>
                                                        <p className="text-sm text-foreground whitespace-pre-wrap leading-relaxed">{s.submission_text}</p>
                                                    </div>
                                                )}
                                                {s.file_url && (
                                                    <SubmissionAttachmentCard url={s.file_url} compact />
                                                )}
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                )}

                {/* ══ STUDENT RESULTS ══════════════════════════════ */}
                {!isStaff && filtered.length > 0 && (
                    <div className="space-y-3">
                        {filtered.map((s: any) => {
                            const max = s.assignments?.max_points ?? 100;
                            const info = s.grade != null ? pctInfo(s.grade, max) : null;
                            const expanded = expandedIds.has(s.id);

                            return (
                                <div key={s.id}
                                    className={`bg-card shadow-sm border rounded-xl overflow-hidden transition-all ${s.status === 'graded' ? 'border-emerald-500/20' :
                                            s.status === 'missing' ? 'border-rose-500/20' : 'border-border'
                                        }`}>
                                    {/* Top progress strip */}
                                    {info && (
                                        <div className="h-1 bg-card shadow-sm">
                                            <div style={{ width: `${info.pct}%` }}
                                                className={`h-1 transition-all duration-700 ${colorClass(info.color, 'bg')}`} />
                                        </div>
                                    )}

                                    <div className="p-4 sm:p-5">
                                        <div className="flex items-start gap-4">
                                            {/* Grade ring */}
                                            <div className="flex-shrink-0">
                                                {info ? (
                                                    <GradeRing pct={info.pct} letter={info.letter} color={info.color} size="sm" />
                                                ) : (
                                                    <div className="w-14 h-14 rounded-full border-2 border-border flex items-center justify-center">
                                                        <span className="text-muted-foreground text-xs font-bold">—</span>
                                                    </div>
                                                )}
                                            </div>

                                            {/* Content */}
                                            <div className="flex-1 min-w-0">
                                                <div className="flex items-center gap-2 flex-wrap mb-1">
                                                    <h4 className="font-bold text-foreground text-sm sm:text-base leading-tight">
                                                        {s.assignments?.title ?? 'Assignment'}
                                                    </h4>
                                                    <Badge status={s.status} learner />
                                                </div>
                                                <p className="text-xs text-muted-foreground truncate">
                                                    {s.assignments?.courses?.title}
                                                    {s.assignments?.courses?.programs?.name ? ` · ${s.assignments.courses.programs.name}` : ''}
                                                </p>
                                                <div className="flex items-center gap-3 sm:gap-4 text-xs text-muted-foreground mt-1.5 flex-wrap">
                                                    {s.assignments?.due_date && (
                                                        <span className="flex items-center gap-1">
                                                            <CalendarIcon className="w-3 h-3" />
                                                            Due {new Date(s.assignments.due_date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}
                                                        </span>
                                                    )}
                                                    {s.submitted_at && (
                                                        <span>Submitted {new Date(s.submitted_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</span>
                                                    )}
                                                    {s.graded_at && (
                                                        <span className="text-emerald-600/60 dark:text-emerald-400/60">
                                                            Graded {new Date(s.graded_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}
                                                        </span>
                                                    )}
                                                </div>

                                                {/* Score detail */}
                                                {info && (
                                                    <div className="flex items-center gap-3 mt-2 flex-wrap">
                                                        <span className={`text-xs font-bold ${colorClass(info.color, 'text')}`}>{info.pct}% · {info.label}</span>
                                                        <span className="text-xs text-muted-foreground">{s.grade}/{max} pts</span>
                                                    </div>
                                                )}
                                            </div>
                                        </div>

                                        {/* Feedback */}
                                        {s.feedback && (
                                            <div className="mt-3">
                                                <button onClick={() => toggleExpand(s.id)}
                                                    className="w-full text-left flex items-center justify-between px-3 py-2 bg-card shadow-sm border border-border rounded-xl text-xs text-muted-foreground hover:text-muted-foreground transition-colors">
                                                    <span className="flex items-center gap-1.5">
                                                        <AcademicCapIcon className="w-3.5 h-3.5" />
                                                        Teacher Feedback
                                                    </span>
                                                    {expanded ? <ChevronUpIcon className="w-3.5 h-3.5" /> : <ChevronDownIcon className="w-3.5 h-3.5" />}
                                                </button>
                                                {expanded && (
                                                    <div className="mt-2 px-3 py-3 bg-emerald-500/5 border border-emerald-500/20 rounded-xl">
                                                        <p className="text-sm text-muted-foreground leading-relaxed">{s.feedback}</p>
                                                    </div>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
                </>)}

            </div>
        </div>
    );
}
