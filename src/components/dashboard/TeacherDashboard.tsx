'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import { isClosedClass } from '@/lib/classes/naming';
import { useAuth } from '@/contexts/auth-context';
import { teamsHref } from '@/components/teams/ClassTeams';
import { buildSchemeHref } from '@/lib/curriculum/href';
import { BanknotesIcon, CalendarDaysIcon, ClipboardDocumentCheckIcon, DocumentChartBarIcon, PencilSquareIcon, PrinterIcon } from '@/lib/icons';
import { MAIN_BUTTON, PLAIN_BUTTON } from '@/components/people/PeopleList';
import { shortClass } from '@/lib/timetable/class-times';
import TeacherQuickMaterialsCard from '@/components/dashboard/TeacherQuickMaterialsCard';

interface DashStats { label: string; value: string | number; icon: any; gradient: string; href?: string }
interface Activity { id: string; title: string; desc: string; time: string; icon: any; color: string }
interface QuickAction { name: string; href: string; icon: any; desc: string }
interface Slot { id: string; class_id?: string; start_time: string; subject: string; room: string | null; school_name?: string }

interface TeacherClassCard {
  id: string;
  name: string;
  current_students: number | null;
  confirmed_students: number;
  unconfirmed_students: number;
  max_students: number | null;
  qa_grade_key: string | null;
  school_id: string | null;
  school_name: string | null;
  program_id: string | null;
  current_course_id: string | null;
}

interface RecentExamItem {
  id: string;
  title: string;
  kind: 'cbt' | 'written';
  status?: string | null;
  href: string;
}

interface TeacherDashboardProps {
  profile: { full_name: string | null; email: string };
  stats: DashStats[];
  activities: Activity[];
  upcomingSlots: Slot[];
  teacherActionCenter: { ungradedAssignments: number; ungradedExams: number } | null;
  quickActions: QuickAction[];
  dataLoading: boolean;
  onRefresh: () => void;
}

function greetingForHour(): string {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

export default function TeacherDashboard({
  profile,
  stats,
  activities,
  upcomingSlots,
  teacherActionCenter,
  dataLoading,
  onRefresh,
}: TeacherDashboardProps) {
  const { profile: authProfile } = useAuth();
  const [myClasses, setMyClasses] = useState<TeacherClassCard[]>([]);
  const [classesLoading, setClassesLoading] = useState(true);
  const [classSearch, setClassSearch] = useState('');
  const [examClassId, setExamClassId] = useState<string>('');
  const [recentExams, setRecentExams] = useState<RecentExamItem[]>([]);
  const [materials, setMaterials] = useState(false);
  const [recentlyOpen, setRecentlyOpen] = useState(false);
  const [showAllClasses, setShowAllClasses] = useState(false);

  const pending = (teacherActionCenter?.ungradedAssignments ?? 0) + (teacherActionCenter?.ungradedExams ?? 0);
  const firstName = (profile.full_name || 'Teacher').trim().split(/\s+/)[0];
  const studentCountStat = stats.find((s) => s.label === 'Students')?.value;

  useEffect(() => {
    const teacherId = authProfile?.id;
    if (!teacherId) {
      setClassesLoading(false);
      return;
    }
    let cancelled = false;
    const db = createClient();
    (async () => {
      try {
        const [classesRes, cbtRes] = await Promise.all([
          fetch('/api/classes?mine=true', { cache: 'no-store' }).then((r) => r.json().catch(() => ({ data: [] }))),
          db
            .from('cbt_exams')
            .select('id, title, is_active, created_at')
            .order('created_at', { ascending: false })
            .limit(4),
        ]);
        if (cancelled) return;
        const rawClasses = Array.isArray(classesRes?.data) ? classesRes.data : [];
        const list: TeacherClassCard[] = rawClasses
          .filter((c: any) => !isClosedClass(c) && !c.hidden)
          .map((c: any) => ({
            id: c.id,
            name: c.name,
            current_students: c.current_students ?? 0,
            confirmed_students: Number(c.confirmed_students ?? c.current_students ?? 0),
            unconfirmed_students: Number(c.unconfirmed_students ?? 0),
            max_students: c.max_students ?? null,
            qa_grade_key: c.qa_grade_key ?? null,
            school_id: c.school_id ?? null,
            school_name: Array.isArray(c.schools) ? c.schools[0]?.name ?? null : c.schools?.name ?? null,
            program_id: c.program_id ?? null,
            current_course_id: c.current_course_id ?? null,
          }));
        setMyClasses(list);
        if (list.length > 0) setExamClassId((prev) => prev || list[0].id);

        const cbtItems: RecentExamItem[] = (cbtRes.data ?? []).map((e: any) => ({
          id: e.id,
          title: e.title || 'Untitled CBT Exam',
          kind: 'cbt',
          status: e.is_active ? 'Live' : 'Draft',
          href: `/dashboard/cbt/${e.id}`,
        }));
        setRecentExams(cbtItems);
      } catch {
        // Non-blocking on transient network errors
      } finally {
        if (!cancelled) setClassesLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [authProfile?.id]);

  const selectedExamClass = useMemo(
    () => myClasses.find((c) => c.id === examClassId) ?? null,
    [myClasses, examClassId],
  );
  const examQueryString = useMemo(() => {
    const p = new URLSearchParams();
    if (selectedExamClass?.id) p.set('class_id', selectedExamClass.id);
    if (selectedExamClass?.current_course_id) p.set('course_id', selectedExamClass.current_course_id);
    if (selectedExamClass?.program_id) p.set('program_id', selectedExamClass.program_id);
    const qs = p.toString();
    return qs ? `?${qs}` : '';
  }, [selectedExamClass]);

  const filteredClasses = useMemo(() => {
    const q = classSearch.trim().toLowerCase();
    if (!q) return myClasses;
    return myClasses.filter((c) =>
      `${c.name} ${c.school_name ?? ''} ${c.qa_grade_key ?? ''}`.toLowerCase().includes(q),
    );
  }, [myClasses, classSearch]);

  const today = new Date();
  const exams = teacherActionCenter?.ungradedExams ?? 0, homework = teacherActionCenter?.ungradedAssignments ?? 0;
  const lessons = upcomingSlots.length;
  const says = [lessons ? `${lessons} lesson${lessons === 1 ? '' : 's'} today` : 'No lessons today', pending ? `${pending} to mark` : 'nothing to mark'].join(', ');
  const classesShown = showAllClasses || classSearch ? filteredClasses : filteredClasses.slice(0, 6);
  const CARD = 'rounded-2xl border border-border bg-card p-5 sm:p-6';
  const FIELD = 'min-h-11 w-full rounded-xl border border-border bg-background px-3 text-base text-foreground sm:text-sm';

  return (
    <div className="space-y-4">
      <section className="rounded-3xl border border-border bg-card p-5 text-foreground sm:p-8">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="break-words text-muted-foreground">{greetingForHour()}, {firstName}. {today.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
            <h1 className="mt-1 text-balance text-2xl font-bold leading-tight sm:text-4xl">{says}.</h1>
          </div>
          <button type="button" onClick={onRefresh} disabled={dataLoading} className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-xl border border-border px-4 text-sm font-semibold text-foreground hover:bg-muted disabled:opacity-50">{dataLoading ? 'Refreshing…' : 'Refresh'}</button>
        </div>
        {(lessons > 0 || pending > 0) && (
          <ul className="mt-5 divide-y divide-border border-t border-border">
            {upcomingSlots.map((slot) => (
              <li key={slot.id} className="flex items-center justify-between gap-3 py-3">
                <span className="flex min-w-0 items-baseline gap-4"><span className="shrink-0 text-lg font-bold tabular-nums">{slot.start_time}</span><span className="min-w-0"><span className="block break-words font-semibold">{slot.subject}</span><span className="block break-words text-sm text-muted-foreground">{[slot.school_name, slot.room && `Room ${slot.room}`].filter(Boolean).join(', ')}</span></span></span>
                <Link href={`/dashboard/attendance${slot.class_id ? `?class_id=${slot.class_id}` : ''}`} className="inline-flex min-h-11 shrink-0 items-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90">Take register</Link>
              </li>
            ))}
            {pending > 0 && (
              <li className="flex items-center justify-between gap-3 py-3">
                <span className="min-w-0"><span className="block font-semibold">{pending} to mark</span><span className="block text-sm text-muted-foreground">{[exams && `${exams} exam${exams === 1 ? '' : 's'}`, homework && `${homework} homework or project`].filter(Boolean).join(', ')}</span></span>
                <Link href="/dashboard/grades" className="inline-flex min-h-11 shrink-0 items-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90">Mark work</Link>
              </li>
            )}
          </ul>
        )}
        <nav aria-label="Teaching" className="mt-5 grid grid-cols-3 gap-2 sm:grid-cols-6">
          {([['Register', '/dashboard/attendance', ClipboardDocumentCheckIcon], ['Mark work', '/dashboard/grades', PencilSquareIcon], ['Write reports', '/dashboard/reports/builder', DocumentChartBarIcon], ['Print results', '/dashboard/results', PrinterIcon], ['Who has paid', '/dashboard/finance?workspace=paid', BanknotesIcon], ['Timetable', '/dashboard/timetable', CalendarDaysIcon]] as const).map(([name, href, Icon]) => <Link key={href} href={href} className="flex min-h-20 flex-col items-center justify-center gap-1.5 rounded-2xl bg-muted px-2 text-center text-sm font-semibold text-foreground hover:bg-muted"><Icon aria-hidden className="h-6 w-6 text-primary" />{name}</Link>)}
        </nav>
      </section>

      <section aria-label="My classes" className={CARD}>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <h2 className="text-xl font-bold text-foreground sm:flex-1">My classes{myClasses.length ? ` (${myClasses.length})` : ''}{studentCountStat != null && <Link href="/dashboard/students" className="ml-3 text-base font-semibold text-primary">{studentCountStat} learners</Link>}</h2>
          {myClasses.length >= 4 && <input type="search" value={classSearch} onChange={(e) => setClassSearch(e.target.value)} placeholder="Find a class" aria-label="Find a class" className={`${FIELD} sm:w-56`} />}
          <Link href="/dashboard/classes" className={PLAIN_BUTTON}>All classes</Link>
        </div>
        {classesLoading ? <p role="status" className="py-8 text-center text-foreground">Opening your classes…</p> : !filteredClasses.length ? (
          <p className="py-8 text-center text-foreground">{myClasses.length ? 'No class matches that.' : 'You have no class yet. Please ask the Rillcod office.'}</p>
        ) : (
          <ul className="mt-2 divide-y divide-border">
            {classesShown.map((cls) => (
              <li key={cls.id} className="flex flex-col gap-3 py-4 lg:flex-row lg:items-center lg:justify-between">
                <div className="min-w-0">
                  <Link href={`/dashboard/classes/${cls.id}`} className="break-words font-bold text-foreground">{shortClass(cls.name)}</Link>
                  <p className="break-words text-sm text-muted-foreground">{[cls.school_name, `${cls.confirmed_students} learner${cls.confirmed_students === 1 ? '' : 's'}`].filter(Boolean).join(', ')}</p>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
                  <Link href={`/dashboard/classes/${cls.id}`} className={MAIN_BUTTON}>Open class</Link>
                  {([
                    ['Register', `/dashboard/attendance?class_id=${cls.id}`],
                    ['Reports', `/dashboard/reports/builder?class_id=${cls.id}${cls.current_course_id ? `&course_id=${cls.current_course_id}` : ''}${cls.school_id ? `&school_id=${cls.school_id}` : ''}`],
                    ['Activity book', buildSchemeHref({ schoolId: cls.school_id, classId: cls.id, book: true })],
                    ['Teams', teamsHref(cls.id)],
                  ] as const).map(([name, href]) => <Link key={name} href={href} className={`${PLAIN_BUTTON} ${name === 'Teams' ? 'max-sm:hidden' : ''}`}>{name}</Link>)}
                </div>
              </li>
            ))}
          </ul>
        )}
        {!classSearch && filteredClasses.length > 6 && <button type="button" onClick={() => setShowAllClasses((v) => !v)} className={`${PLAIN_BUTTON} mt-2 w-full`}>{showAllClasses ? 'Show fewer' : `Show all ${filteredClasses.length}`}</button>}
      </section>

      <section aria-label="Exams and lesson materials" className={CARD}>
        <h2 className="text-xl font-bold text-foreground">Exams and lesson materials</h2>
        <div className="mt-3 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
          {myClasses.length > 0 && <select aria-label="For which class" value={examClassId} onChange={(e) => setExamClassId(e.target.value)} className={`${FIELD} col-span-2 sm:w-auto sm:max-w-sm`}>{myClasses.map((c) => <option key={c.id} value={c.id}>{shortClass(c.name)}{c.school_name ? `, ${c.school_name}` : ''}</option>)}</select>}
          <Link href={`/dashboard/cbt/new${examQueryString}`} className={PLAIN_BUTTON}>New computer exam</Link>
          <Link href={`/dashboard/cbt/new${examQueryString ? `${examQueryString}&` : '?'}sit=print`} className={PLAIN_BUTTON}>New paper exam</Link>
          <button type="button" aria-expanded={materials} onClick={() => setMaterials((v) => !v)} className={PLAIN_BUTTON}>{materials ? 'Close lesson materials' : 'Lesson materials'}</button>
        </div>
        {materials && <div className="mt-3 border-t border-border pt-3"><TeacherQuickMaterialsCard embedded selectedClassId={examClassId} teacherClasses={myClasses.map((c) => ({ id: c.id, name: c.name, current_course_id: c.current_course_id, program_id: c.program_id, school_name: c.school_name }))} /></div>}
        {recentExams.length > 0 && (
          <>
            <ul aria-label="Latest exams" className="mt-3 divide-y divide-border">
              {recentExams.map((ex) => <li key={ex.id}><Link href={ex.href} className="flex min-h-12 items-center justify-between gap-3 py-2 text-foreground"><span className="min-w-0 break-words font-semibold">{ex.title}</span><span className="shrink-0 text-sm text-muted-foreground">{ex.status === 'Live' ? 'Open to learners' : 'Not open yet'}</span></Link></li>)}
            </ul>
            <Link href="/dashboard/cbt" className={`${PLAIN_BUTTON} mt-2`}>All exams</Link>
          </>
        )}
      </section>

      {activities.length > 0 && (
        <section aria-label="What happened lately" className={CARD}>
          <h2 className="text-xl font-bold text-foreground">What happened lately</h2>
          <ul className="mt-2 divide-y divide-border">
            {(recentlyOpen ? activities : activities.slice(0, 4)).map((a) => <li key={a.id} className="flex items-start justify-between gap-3 py-3"><span className="min-w-0"><span className="block break-words font-semibold text-foreground">{a.title}</span><span className="block break-words text-sm text-muted-foreground">{a.desc}</span></span><span className="shrink-0 text-sm text-muted-foreground">{a.time}</span></li>)}
          </ul>
          {activities.length > 4 && <button type="button" onClick={() => setRecentlyOpen((v) => !v)} className={`${PLAIN_BUTTON} mt-2 w-full`}>{recentlyOpen ? 'Show fewer' : 'Show more'}</button>}
        </section>
      )}
    </div>
  );
}
