// @refresh reset
'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '@/contexts/auth-context';
import { ArrowLeftIcon, CheckCircleIcon, ChevronRightIcon, EnvelopeIcon, ExclamationTriangleIcon, PencilIcon, PrinterIcon, ShareIcon } from '@/lib/icons';
import AIMarkdown from '@/components/ai/AIMarkdown';
import { HandInForm } from '@/components/assignments/HandInForm';
import { HandedInWork } from '@/components/assignments/HandedInWork';
import { WeekStrip } from '@/components/classes/WeekStrip';
import { MAIN_BUTTON, PLAIN_BUTTON } from '@/components/people/PeopleList';
import { Sheet } from '@/components/people/Sheet';
import ShareToParentModal from '@/components/share/ShareToParentModal';
import UniversalFilePreviewModal from '@/components/submissions/UniversalFilePreviewModal';
import { hasProtectedAssignmentScoreEvidence } from '@/lib/academic/record-retention';
import { assignmentMessage, assignmentSheetHtml, kindOf, longDate } from '@/lib/assignments/assignment-sheet';
import { learnerSubmissionLabel, learnerSubmissionState, staffSubmissionLabel } from '@/lib/assignments/learner-state';
import { roleHasCapability } from '@/lib/auth/capabilities';
import { buildClassTeachingHref } from '@/lib/curriculum/href';
import { printHtml } from '@/lib/print/print-document';

const CARD = 'rounded-2xl border border-border bg-card p-4 sm:p-6';
const TITLE = 'text-lg font-bold text-foreground';

function Fold({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="group rounded-2xl border border-border bg-card">
      <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 px-4 text-base font-bold sm:px-6">{title}<ChevronRightIcon className="h-5 w-5 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" /></summary>
      <div className="border-t border-border p-4 sm:p-6">{children}</div>
    </details>
  );
}

export default function AssignmentDetailPage() {
  const id = useParams()?.id as string;
  const searchParams = useSearchParams();
  const classId = searchParams?.get('class_id');
  const childId = searchParams?.get('student');
  const { profile, loading: authLoading } = useAuth();
  const [assignment, setAssignment] = useState<any>(null);
  const [submission, setSubmission] = useState<any>(null);
  const [changing, setChanging] = useState(false);
  const [justSent, setJustSent] = useState(false);
  const [draftWarning, setDraftWarning] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tries, setTries] = useState(0);
  const [photo, setPhoto] = useState<string | null>(null);
  const [looking, setLooking] = useState<any | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [emailOpen, setEmailOpen] = useState(false);
  const [emailTo, setEmailTo] = useState('');
  const [emailSending, setEmailSending] = useState(false);
  const [emailNote, setEmailNote] = useState<{ ok: boolean; line: string } | null>(null);

  const isStaff = ['admin', 'teacher', 'school'].includes(profile?.role ?? '');
  const isParent = profile?.role === 'parent';
  const isLearner = profile?.role === 'student';
  const canGrade = roleHasCapability(profile?.role, 'grade');

  useEffect(() => {
    if (authLoading || !profile || !id) return;
    let gone = false;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const child = isParent && childId ? `?studentId=${encodeURIComponent(childId)}` : '';
        const res = await fetch(isStaff ? `/api/assignments/${id}` : `/api/assignments/${id}/student${child}`, { cache: 'no-store' });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json.error || 'This work did not open. Please try again.');
        if (gone) return;
        setAssignment(json.data);
        if (!isStaff) setSubmission(json.data?.assignment_submissions?.[0] ?? null);
      } catch (cause) {
        if (!gone) setError(cause instanceof TypeError ? 'This work did not open. Check your internet and try again.' : (cause as Error).message);
      } finally {
        if (!gone) setLoading(false);
      }
    })();
    return () => { gone = true; };
  }, [authLoading, profile, id, isStaff, isParent, childId, tries]);

  if (authLoading || loading) return (
    <div className="mobile-page-root flex min-h-screen items-center justify-center bg-background">
      <div role="status" className="flex flex-col items-center gap-3">
        <div className="h-10 w-10 animate-spin rounded-full border-4 border-primary border-t-transparent" />
        <p className="text-sm text-muted-foreground">Opening…</p>
      </div>
    </div>
  );

  const listHref = isParent ? '/dashboard/parent-grades' : '/dashboard/assignments';
  if (error || !assignment) return (
    <div className="mobile-page-root flex min-h-screen items-center justify-center bg-background px-4">
      <div role="alert" className="space-y-4 text-center">
        <ExclamationTriangleIcon className="mx-auto h-10 w-10 text-rose-700 dark:text-rose-400" />
        <p className="text-base font-semibold text-foreground">{error ?? 'This work was not found.'}</p>
        <div className="flex justify-center gap-2">
          <button type="button" onClick={() => setTries((count) => count + 1)} className={MAIN_BUTTON}>Try again</button>
          <Link href={listHref} className={PLAIN_BUTTON}>Go back</Link>
        </div>
      </div>
    </div>
  );

  const max = assignment.max_points ?? 100;
  const homeClassId = classId || assignment.class_id || null;
  const backHref = isParent ? listHref : homeClassId
    ? isStaff ? buildClassTeachingHref({ classId: homeClassId, courseId: assignment.course_id, week: assignment.curriculum_week_number }) : `/dashboard/classes/${homeClassId}`
    : listHref;
  const questions: any[] = Array.isArray(assignment.questions) ? assignment.questions : [];
  const deliverables: string[] = Array.isArray(assignment.metadata?.deliverables) ? assignment.metadata.deliverables : [];
  const rubric: any[] = Array.isArray(assignment.metadata?.rubric) ? assignment.metadata.rubric : [];
  const late = !!assignment.due_date && new Date(assignment.due_date) < new Date();

  // The learner's own side.
  const state = learnerSubmissionState(submission?.status);
  const marked = state === 'complete' && submission?.grade != null;
  const sentBack = submission?.status === 'returned_for_revision';
  const handedIn = !!submission && (state === 'review' || state === 'complete' || sentBack);
  const mayChange = isLearner && !!submission && state === 'review' && !hasProtectedAssignmentScoreEvidence(submission) && assignment.is_active !== false;
  const writing = isLearner && (!handedIn || changing || (sentBack && !hasProtectedAssignmentScoreEvidence(submission)));

  // The staff side.
  const papers: any[] = isStaff && Array.isArray(assignment.assignment_submissions) ? assignment.assignment_submissions : [];
  const toMark = papers.filter((row) => learnerSubmissionState(row.status) === 'review').length;
  const scored = papers.filter((row) => row.grade != null);
  const average = scored.length ? Math.round(scored.reduce((sum, row) => sum + Number(row.grade), 0) / scored.length * 10) / 10 : null;
  const order = [...papers].sort((a, b) =>
    Number(learnerSubmissionState(b.status) === 'review') - Number(learnerSubmissionState(a.status) === 'review')
    || (a.portal_users?.full_name ?? '').localeCompare(b.portal_users?.full_name ?? ''));
  const markHref = (row?: any) => `/dashboard/grades?assignment_id=${id}${row ? `&submission_id=${row.id}` : ''}`;

  const sheet = () => assignmentSheetHtml(assignment, profile?.school_name, window.location.origin);

  async function sendPdf() {
    if (!emailTo.trim() || emailSending) return;
    setEmailSending(true);
    setEmailNote(null);
    try {
      const { generateHtmlStringToPDFBase64 } = await import('@/lib/pdf-utils');
      const content = await generateHtmlStringToPDFBase64(sheet());
      const res = await fetch('/api/inbox/email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to: emailTo.trim(),
          subject: `${kindOf(assignment)}: ${assignment.title}`,
          body: `The work "${assignment.title}" is attached to this email.${assignment.due_date ? `\n\nHand it in by ${longDate(assignment.due_date)}.` : ''}\n\nRillcod Technologies`,
          attachments: [{ filename: `${String(assignment.title || 'Assignment').replace(/[^\w-]+/g, '_')}.pdf`, content }],
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'The email was not sent. Please try again.');
      setEmailNote({ ok: true, line: `Sent to ${emailTo.trim()}.` });
      setEmailTo('');
    } catch (cause) {
      setEmailNote({ ok: false, line: cause instanceof TypeError ? 'The email was not sent. Check your internet and try again.' : (cause as Error).message });
    } finally {
      setEmailSending(false);
    }
  }

  const task = (
    <div className="space-y-6">
      {assignment.description && <AIMarkdown content={assignment.description} className="text-base text-foreground" />}
      {assignment.instructions && <AIMarkdown content={assignment.instructions} className="text-base text-foreground" />}
      {deliverables.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-base font-bold">What to hand in</h3>
          <ul className="list-disc space-y-1 pl-5 text-base text-foreground">{deliverables.map((item, i) => <li key={i}>{item}</li>)}</ul>
        </div>
      )}
      {rubric.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-base font-bold">How it is marked</h3>
          <ul className="divide-y divide-border rounded-xl border border-border">
            {rubric.map((part, i) => (
              <li key={i} className="flex items-start justify-between gap-4 px-4 py-3 text-sm">
                <span><span className="font-semibold">{part.criterion}</span>{part.description && <span className="mt-0.5 block text-muted-foreground">{part.description}</span>}</span>
                <span className="shrink-0 font-semibold">{part.maxPoints} marks</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
  const hasTask = !!(assignment.description || assignment.instructions || deliverables.length || rubric.length);

  return (
    <div className="mobile-page-root min-h-screen bg-background text-foreground">
      <ShareToParentModal open={shareOpen} onClose={() => setShareOpen(false)} defaultMessage={typeof window === 'undefined' ? '' : assignmentMessage(assignment, window.location.origin)} title={assignment.title} />
      {photo && <UniversalFilePreviewModal url={photo} onClose={() => setPhoto(null)} />}
      {emailOpen && (
        <Sheet title="Send as a PDF" note="The question paper goes by email, ready to print." onClose={() => setEmailOpen(false)}
          foot={<button type="button" onClick={() => void sendPdf()} disabled={!emailTo.trim() || emailSending} className={MAIN_BUTTON}>{emailSending ? 'Sending…' : 'Send'}</button>}>
          <label className="block space-y-2">
            <span className="text-sm font-semibold">Send to this email</span>
            <input type="email" inputMode="email" autoComplete="email" value={emailTo} onChange={(event) => setEmailTo(event.target.value)} placeholder="name@example.com" className="min-h-12 w-full rounded-xl border border-border bg-background px-4 text-base focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20" />
          </label>
          {emailNote && <p role={emailNote.ok ? 'status' : 'alert'} className={`font-semibold ${emailNote.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-300'}`}>{emailNote.line}</p>}
        </Sheet>
      )}
      {looking && (
        <Sheet title={looking.portal_users?.full_name ?? 'Learner'} note={looking.grade != null ? `${looking.grade} out of ${max}` : staffSubmissionLabel(looking.status)} onClose={() => setLooking(null)}>
          {looking.feedback && <p className="whitespace-pre-wrap rounded-xl bg-muted/50 px-4 py-3"><span className="font-semibold">Teacher: </span>{looking.feedback}</p>}
          <HandedInWork work={looking} questions={questions} learner={looking.portal_users?.full_name} />
        </Sheet>
      )}

      <div className="mx-auto max-w-3xl space-y-4 px-4 py-4 sm:px-6 sm:py-6">
        <Link href={backHref} className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-primary"><ArrowLeftIcon className="h-4 w-4" />{isParent ? 'Back to results' : homeClassId ? 'Back to class' : 'All assignments'}</Link>
        <WeekStrip kind="assignment" id={id} current={assignment.assignment_type === 'project' ? 'project' : 'assignment'} />

        <header className={`${CARD} space-y-3`}>
          <div>
            <p className="text-sm text-muted-foreground">{[kindOf(assignment), assignment.courses?.title].filter(Boolean).join(' · ')}</p>
            <h1 className="break-words text-2xl font-bold sm:text-3xl">{assignment.title}</h1>
          </div>
          <p className="text-base text-foreground">
            {assignment.due_date
              ? <>{late ? 'It was due' : 'Hand in by'} <span className="font-semibold">{longDate(assignment.due_date)}</span>. </>
              : null}
            {max} marks.
          </p>
          {!isStaff && !writing && submission?.status && !marked && <p className="text-sm font-semibold">{learnerSubmissionLabel(submission.status)}</p>}
          {canGrade && (
            <div className="flex flex-wrap gap-2 border-t border-border pt-3">
              <button type="button" onClick={() => setShareOpen(true)} className={PLAIN_BUTTON}><ShareIcon className="mr-2 h-4 w-4" />Share with parents</button>
              <button type="button" onClick={() => printHtml(sheet())} className={PLAIN_BUTTON}><PrinterIcon className="mr-2 h-4 w-4" />Print</button>
              <button type="button" onClick={() => { setEmailNote(null); setEmailOpen(true); }} className={PLAIN_BUTTON}><EnvelopeIcon className="mr-2 h-4 w-4" />Send as a PDF</button>
              <Link href={`/dashboard/assignments/${id}/edit`} className={PLAIN_BUTTON}><PencilIcon className="mr-2 h-4 w-4" />Edit</Link>
              {assignment.assignment_type === 'coding' && <Link href={`/dashboard/playground?assignmentId=${id}`} className={PLAIN_BUTTON}>Try the code</Link>}
            </div>
          )}
        </header>

        {justSent && (
          <div role="status" className="space-y-1 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4 sm:p-6">
            <p className="flex items-center gap-2 text-lg font-bold"><CheckCircleIcon className="h-6 w-6 text-emerald-700 dark:text-emerald-400" /> Your work is handed in</p>
            <p className="text-base">{submission?.status === 'graded' && submission?.grade != null ? `Your score: ${submission.grade} out of ${max}.` : 'Waiting for teacher feedback.'}</p>
          </div>
        )}
        {draftWarning && (
          <div role="status" className="flex items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 pl-4 pr-2 text-sm">
            <span className="py-2">{draftWarning}</span>
            <button type="button" onClick={() => setDraftWarning(null)} className="min-h-11 shrink-0 px-2 font-semibold text-primary">Close</button>
          </div>
        )}

        {!isStaff && marked && !justSent && (
          <section aria-label="Mark" className={`${CARD} space-y-4`}>
            <div>
              <p className="text-sm text-muted-foreground">{isParent ? "Your child's mark" : 'Your mark'}</p>
              <p className="text-4xl font-bold">{submission.grade} <span className="text-lg font-semibold text-muted-foreground">out of {max}</span></p>
            </div>
            {Array.isArray(submission.grading_details?.rubric_scores) && submission.grading_details.rubric_scores.length > 0 && (
              <ul className="divide-y divide-border rounded-xl border border-border text-sm">
                {submission.grading_details.rubric_scores.map((row: any) => (
                  <li key={row.criterionIndex} className="flex items-center justify-between gap-4 px-4 py-3"><span>{row.criterion}</span><span className="shrink-0 font-semibold">{row.earned} out of {row.maximum}</span></li>
                ))}
              </ul>
            )}
          </section>
        )}
        {!isStaff && submission?.feedback && (
          <section className={`space-y-2 rounded-2xl border p-4 sm:p-6 ${sentBack ? 'border-amber-500/40 bg-amber-500/10' : 'border-border bg-card'}`}>
            <h2 className={TITLE}>{sentBack ? (isParent ? 'The teacher asked for a correction' : 'Your teacher asks you to correct this') : 'What the teacher says'}</h2>
            <p className="whitespace-pre-wrap break-words text-base leading-relaxed">{submission.feedback}</p>
          </section>
        )}

        {isStaff && (
          <section className="overflow-hidden rounded-2xl border border-border bg-card">
            <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
              <div>
                <h2 className={TITLE}>{papers.length ? `${papers.length} handed in` : 'No one has handed this in yet'}</h2>
                {papers.length > 0 && <p className="text-sm text-muted-foreground">{[toMark ? `${toMark} to mark` : 'All marked', average != null && `average ${average} out of ${max}`].filter(Boolean).join(' · ')}</p>}
              </div>
              {canGrade && toMark > 0 && <Link href={markHref()} className={`${MAIN_BUTTON} w-full sm:w-auto`}>Mark {toMark}</Link>}
            </div>
            {order.length > 0 && (
              <ul className="divide-y divide-border border-t border-border">
                {order.map((row) => {
                  const inside = (
                    <>
                      <span className="min-w-0 flex-1">
                        <span className="block break-words text-base font-semibold">{row.portal_users?.full_name ?? 'Learner'}</span>
                        <span className="block text-sm text-muted-foreground">{[staffSubmissionLabel(row.status), row.submitted_at && new Date(row.submitted_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })].filter(Boolean).join(' · ')}</span>
                      </span>
                      {row.grade != null && <span className="shrink-0 text-base font-bold">{row.grade} <span className="text-sm font-normal text-muted-foreground">out of {max}</span></span>}
                      <ChevronRightIcon className="h-5 w-5 shrink-0 text-muted-foreground" />
                    </>
                  );
                  const line = 'flex min-h-16 w-full items-center gap-3 px-4 py-3 text-left hover:bg-muted/50 sm:px-6';
                  return <li key={row.id}>{canGrade ? <Link href={markHref(row)} className={line}>{inside}</Link> : <button type="button" onClick={() => setLooking(row)} className={line}>{inside}</button>}</li>;
                })}
              </ul>
            )}
          </section>
        )}

        {hasTask && (isStaff || writing || !handedIn
          ? <section className={`${CARD} space-y-3`}><h2 className={TITLE}>What to do</h2>{task}</section>
          : <Fold title="What to do">{task}</Fold>)}

        {isStaff && questions.length > 0 && (
          <Fold title={`${questions.length} ${questions.length === 1 ? 'question' : 'questions'}${canGrade ? ' and answers' : ''}`}>
            <ol className="space-y-5">
              {questions.map((question, i) => (
                <li key={i} className="space-y-2 text-base">
                  <p className="whitespace-pre-wrap font-semibold">{i + 1}. {question.question_text} <span className="whitespace-nowrap text-sm font-normal text-muted-foreground">({question.points ?? 1} {Number(question.points ?? 1) === 1 ? 'mark' : 'marks'})</span></p>
                  {Array.isArray(question.options) && question.options.length > 0 && (
                    <ul className="grid gap-1 sm:grid-cols-2">{question.options.map((option: string, oi: number) => <li key={oi} className="rounded-lg bg-muted/40 px-3 py-2 text-sm">{String.fromCharCode(65 + oi)}. {option}</li>)}</ul>
                  )}
                  {question.correct_answer && <p className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">Answer: {question.correct_answer}</p>}
                </li>
              ))}
            </ol>
          </Fold>
        )}

        {writing && (assignment.is_active === false
          ? <p className={CARD}>This work is closed. Ask your teacher if you still need to hand it in.</p>
          : (
            <section className={`${CARD} space-y-4`}>
              <div>
                <h2 className={TITLE}>{sentBack ? 'Correct your work' : changing ? 'Change your work' : 'Your work'}</h2>
                {late && !handedIn && <p className="text-sm text-muted-foreground">You can still hand it in. It will show as late.</p>}
              </div>
              <HandInForm key={submission?.version ?? 'new'} assignment={assignment} submission={submission} learnerId={profile!.id} onPreview={setPhoto}
                onCancel={changing ? () => setChanging(false) : undefined}
                onDone={(saved, note) => {
                  setSubmission((current: any) => ({ ...current, ...saved }));
                  setChanging(false);
                  setJustSent(true);
                  setDraftWarning(note ?? null);
                  window.scrollTo({ top: 0 });
                }} />
            </section>
          ))}

        {!isStaff && handedIn && !writing && (
          <section className={`${CARD} space-y-4`}>
            <h2 className={TITLE}>{isParent ? "Your child's work" : 'Your work'}</h2>
            <HandedInWork work={submission} questions={questions} />
            {mayChange && <button type="button" onClick={() => { setJustSent(false); setChanging(true); }} className={`${PLAIN_BUTTON} w-full sm:w-auto`}>Change my work</button>}
            {isLearner && !marked && !mayChange && state === 'review' && <p className="text-sm text-muted-foreground">Need a correction? Ask your teacher.</p>}
          </section>
        )}
        {isParent && !handedIn && (
          <section className={`${CARD} space-y-1`}>
            <h2 className={TITLE}>Not handed in yet</h2>
            <p className="text-base">Your child can open this work with their own login, take a photo of the page and hand it in.</p>
          </section>
        )}
      </div>
    </div>
  );
}
