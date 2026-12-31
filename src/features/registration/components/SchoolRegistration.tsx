'use client';

import { useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import Link from 'next/link';
import { ArrowRight, Check, FileText, Laptop, Loader2, School, UsersRound } from 'lucide-react';
import { fetchActionJson, friendlyActionError } from '@/lib/async-timeout';
import { FormWelcome } from '@/components/forms/FormWelcome';
import { Agree, Choices, Field, FormPart, KeptNote, MoreQuestions, boxLook, goToFirstProblem, labelLook } from '@/components/forms/FormKit';
import Modal from '@/components/ui/Modal';
import { useKeptForm } from '@/hooks/useKeptForm';
import { useIsNativeApp } from '@/hooks/useIsNativeApp';
import { formatWhatsApp, isValidWhatsApp, suggestEmail } from '@/lib/form-helpers';
import { EQUIPMENT } from '@/lib/partnerships/promises';
import { validateEmail } from '@/lib/validation';

const STATES = ['Abia', 'Adamawa', 'Akwa Ibom', 'Anambra', 'Bauchi', 'Bayelsa', 'Benue', 'Borno', 'Cross River', 'Delta', 'Ebonyi', 'Edo', 'Ekiti', 'Enugu', 'FCT', 'Gombe', 'Imo', 'Jigawa', 'Kaduna', 'Kano', 'Katsina', 'Kebbi', 'Kogi', 'Kwara', 'Lagos', 'Nasarawa', 'Niger', 'Ogun', 'Ondo', 'Osun', 'Oyo', 'Plateau', 'Rivers', 'Sokoto', 'Taraba', 'Yobe', 'Zamfara'];

const EMPTY = {
  schoolName: '', schoolType: '', principalName: '', schoolAddress: '', lga: '', city: '', state: '',
  schoolPhone: '', schoolEmail: '', studentCount: '', programInterest: 'All Programmes', termsAgreement: false,
};
type Form = typeof EMPTY;

function Terms({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const list = 'list-disc space-y-1 pl-5 text-sm text-foreground';
  return (
    <Modal isOpen={isOpen} onClose={onClose} title="How the partnership works" size="md">
      <div className="space-y-5">
        <div>
          <h3 className="font-bold text-foreground">Sharing the fees</h3>
          <p className="text-sm text-foreground">The usual share is 70% to Rillcod and 30% to the school. The exact share is written in the agreement you sign.</p>
        </div>
        <div>
          <h3 className="font-bold text-foreground">What Rillcod brings</h3>
          <ul className={list}>
            <li>Teachers who come to the school</li>
            <li>The lessons, the learner books and the online account</li>
            <li>A report for every learner each term</li>
            <li>{EQUIPMENT.short}</li>
          </ul>
        </div>
        <div>
          <h3 className="font-bold text-foreground">What the school gives</h3>
          <ul className={list}>
            <li>A classroom or computer room</li>
            <li>A place on the timetable</li>
            <li>Help with adding learners and collecting fees</li>
          </ul>
        </div>
        <p className="text-sm text-muted-foreground">The lessons and books belong to Rillcod and are used only in partner schools.</p>
      </div>
    </Modal>
  );
}

function RequestStatus() {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<{ name: string; status: string; created_at?: string | null } | null>(null);
  const [problem, setProblem] = useState('');
  const look = async (e: FormEvent) => {
    e.preventDefault();
    setProblem(''); setFound(null);
    if (!validateEmail(email)) { setProblem('Type the email you used.'); return; }
    setBusy(true);
    try {
      const { response, data } = await fetchActionJson<{ error?: string; school?: NonNullable<typeof found> }>(`/api/schools?email=${encodeURIComponent(email.trim())}`);
      if (response.status === 404) setProblem('We found no request from this email. Check the spelling, or send a new one above.');
      else if (!response.ok || !data.school) setProblem('We could not check just now. Please try again.');
      else setFound(data.school);
    } catch { setProblem('We could not check just now. Please try again.'); } finally { setBusy(false); }
  };
  const words = found?.status === 'approved' ? 'is a partner school. Sign in with the login we sent you.' : found?.status === 'rejected' ? 'was not accepted. Please contact us if you would like to talk about it.' : 'has been received. We are looking at it.';
  return (
    <details className="mt-5 rounded-xl border border-border bg-card px-4">
      <summary className="flex min-h-12 cursor-pointer items-center text-sm font-semibold text-foreground">Already sent a request? See where it has reached</summary>
      <form noValidate onSubmit={look} className="space-y-3 pb-4">
        <Field label="The email you used" problem={problem}>
          <input type="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" className={boxLook(!!problem)} />
        </Field>
        <button type="submit" disabled={busy} className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-border px-5 text-sm font-semibold text-foreground disabled:opacity-60">
          {busy && <Loader2 className="h-4 w-4 animate-spin" />} Check
        </button>
        {found && <p role="status" className="text-sm text-foreground"><strong>{found.name}</strong> {words}</p>}
      </form>
    </details>
  );
}

const POINTS = [
  { icon: UsersRound, title: 'Our teachers come to you', say: 'With the lessons, the learner books and an online account for each learner.' },
  { icon: FileText, title: 'A report for every learner', say: 'Each term, for the parent and for the school.' },
  { icon: Laptop, title: EQUIPMENT.label, say: EQUIPMENT.short },
] as const;
const STEPS = ['Send this form', 'We call or write to agree a day to talk', 'We sign an agreement, then classes start'];

/** `inPage` when it sits lower on a page that already has its own title. */
export function SchoolRegistration({ inPage = false }: { inPage?: boolean } = {}) {
  const isNativeApp = useIsNativeApp();
  const formRef = useRef<HTMLFormElement>(null);
  const [form, setForm] = useState<Form>(EMPTY);
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [err, setErr] = useState('');
  const [emailHint, setEmailHint] = useState<string | null>(null);
  const [showTerms, setShowTerms] = useState(false);
  const { kept, forget } = useKeptForm<Form>('rillcod-school-registration-draft', form, {
    restore: (old) => setForm((p) => ({ ...p, ...old, termsAgreement: false })),
    typed: (f) => Boolean(f.schoolName?.trim() || f.schoolPhone?.trim() || f.schoolEmail?.trim()),
    leaveOut: ['termsAgreement'],
    off: submitted,
  });

  const put = <K extends keyof Form>(name: K, value: Form[K]) => setForm((p) => ({ ...p, [name]: value }));
  const set = (e: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => put(e.target.name as keyof Form, e.target.value);

  const problems = useMemo(() => {
    const p: Partial<Record<keyof Form, string>> = {};
    if (!form.schoolName.trim()) p.schoolName = 'Type the name of the school.';
    if (!form.schoolType) p.schoolType = 'Choose one.';
    if (!form.schoolAddress.trim()) p.schoolAddress = 'Type the address, with the town.';
    if (!form.state) p.state = 'Choose the state.';
    if (!form.principalName.trim()) p.principalName = 'Type your name.';
    if (!form.schoolPhone.trim()) p.schoolPhone = 'Type a phone number.';
    else if (!isValidWhatsApp(formatWhatsApp(form.schoolPhone))) p.schoolPhone = 'Check this number. A Nigerian number has 11 digits, such as 08012345678.';
    if (!form.schoolEmail.trim()) p.schoolEmail = 'Type an email.';
    else if (!validateEmail(form.schoolEmail)) p.schoolEmail = 'This email does not look complete.';
    if (!form.termsAgreement) p.termsAgreement = 'Please tick this to go on.';
    return p;
  }, [form]);
  const bad = attempted ? problems : {};
  const answered = (...boxes: Array<keyof Form>) => boxes.every((box) => !problems[box]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setAttempted(true); setErr('');
    if (Object.keys(problems).length) { goToFirstProblem(formRef.current); return; }
    setLoading(true);
    try {
      const { response, data } = await fetchActionJson<{ error?: string }>('/api/schools', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          schoolName: form.schoolName.trim(), schoolType: form.schoolType, principalName: form.principalName.trim(),
          schoolAddress: form.schoolAddress.trim(), lga: form.lga.trim(), city: form.city.trim(), state: form.state,
          schoolPhone: formatWhatsApp(form.schoolPhone), schoolEmail: form.schoolEmail.trim(),
          studentCount: form.studentCount, programInterest: form.programInterest,
        }),
      });
      if (!response.ok) throw new Error(data.error || 'We could not send this just now. Please try again.');
      forget();
      setSubmitted(true);
    } catch (error: unknown) {
      setErr(friendlyActionError(error, 'We could not send this just now. Please try again.'));
    } finally { setLoading(false); }
  };

  if (submitted) return (
    <div className="mx-auto w-full max-w-lg space-y-4 rounded-2xl border border-border bg-card p-6 shadow-sm sm:p-8">
      <div className="flex items-start gap-3">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"><Check className="h-6 w-6" /></span>
        <div>
          <h2 className="text-xl font-bold text-foreground">Thank you. We have your request</h2>
          <p className="mt-1 text-sm text-muted-foreground">We will call or write to you about {form.schoolName} and agree a day to talk. You can see where it has reached on this page with your email.</p>
        </div>
      </div>
      <Link href={isNativeApp ? '/login' : '/'} className="flex min-h-12 items-center justify-center rounded-xl bg-primary px-6 text-sm font-bold text-primary-foreground">{isNativeApp ? 'Go to sign in' : 'Back to the home page'}</Link>
    </div>
  );

  return (
    <div className="mx-auto w-full max-w-2xl py-2 lg:max-w-6xl">
      <Terms isOpen={showTerms} onClose={() => setShowTerms(false)} />
      <div className="grid items-start gap-4 lg:grid-cols-[24rem_minmax(0,1fr)] lg:gap-7">
      <FormWelcome tone="school" heading={inPage ? 'h2' : 'h1'} title="Bring Rillcod to your school" say="Coding, AI and robotics lessons for your learners, taught at your school. Send this short form and we will contact you." points={POINTS} steps={STEPS} />
      <div>
      <form ref={formRef} noValidate onSubmit={handleSubmit} className="space-y-7 rounded-3xl border border-border bg-card p-5 shadow-xl sm:p-8">
        {kept && <KeptNote onClear={() => { forget(); setForm(EMPTY); setAttempted(false); }} />}
        <FormPart step={1} done={answered('schoolName', 'schoolType', 'schoolAddress', 'state')} title="The school">
          <Field label="Name of the school" problem={bad.schoolName}>
            <input name="schoolName" value={form.schoolName} onChange={set} autoComplete="organization" className={boxLook(!!bad.schoolName)} />
          </Field>
          <Choices label="Which classes do you have?" name="type" columns={3} value={form.schoolType} onChange={(v) => put('schoolType', v)} problem={bad.schoolType}
            options={[{ value: 'Primary', label: 'Primary' }, { value: 'Secondary', label: 'Secondary' }, { value: 'Both', label: 'Both' }]} />
          <Field label="Address and town" problem={bad.schoolAddress}>
            <input name="schoolAddress" value={form.schoolAddress} onChange={set} autoComplete="street-address" className={boxLook(!!bad.schoolAddress)} />
          </Field>
          <Field label="State" problem={bad.state}>
            <select name="state" value={form.state} onChange={set} className={boxLook(!!bad.state)}>
              <option value="">Choose</option>
              {STATES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </Field>
        </FormPart>

        <FormPart step={2} done={answered('principalName', 'schoolPhone', 'schoolEmail')} title="Who we should talk to">
          <Field label="Your name" problem={bad.principalName}>
            <input name="principalName" value={form.principalName} onChange={set} autoComplete="name" className={boxLook(!!bad.principalName)} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="WhatsApp number" problem={bad.schoolPhone}>
              <input type="tel" inputMode="tel" name="schoolPhone" value={form.schoolPhone} onChange={set} autoComplete="tel" placeholder="08012345678" className={boxLook(!!bad.schoolPhone)} />
            </Field>
            <Field label="Email" problem={bad.schoolEmail} hint="The school's login is sent here later.">
              <input type="email" inputMode="email" name="schoolEmail" value={form.schoolEmail} onChange={set} onBlur={() => setEmailHint(suggestEmail(form.schoolEmail))} autoComplete="email" className={boxLook(!!bad.schoolEmail)} />
              {emailHint && <button type="button" onClick={() => { put('schoolEmail', emailHint); setEmailHint(null); }} className="min-h-11 text-left text-sm font-semibold text-primary">Did you mean {emailHint}? Tap to use it.</button>}
            </Field>
          </div>
        </FormPart>

        <MoreQuestions>
          <Field label="About how many learners do you have?">
            <input type="number" inputMode="numeric" min={0} name="studentCount" value={form.studentCount} onChange={set} className={boxLook()} />
          </Field>
          <Field label="What are you most interested in?">
            <select name="programInterest" value={form.programInterest} onChange={set} className={boxLook()}>
              <option value="All Programmes">Everything: coding, robotics and AI</option>
              <option value="Robotics Programming">Robotics</option>
              <option value="Coding Fundamentals">Coding</option>
            </select>
          </Field>
          <Field label="Local government area">
            <input name="lga" value={form.lga} onChange={set} className={boxLook()} />
          </Field>
        </MoreQuestions>

        <div className="space-y-4 border-t border-border pt-6">
          <Agree name="termsAgreement" checked={form.termsAgreement} onChange={(on) => put('termsAgreement', on)} problem={bad.termsAgreement}>
            These details are correct, and I have read <button type="button" onClick={() => setShowTerms(true)} className="font-semibold text-primary underline underline-offset-2">how the partnership works</button>.
          </Agree>
          {err && <p role="alert" className={`rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 ${labelLook(true)}`}>{err}</p>}
          <button type="submit" disabled={loading} className="inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-6 text-base font-bold text-white transition-colors hover:bg-emerald-800 disabled:opacity-60">
            {loading ? <><Loader2 className="h-5 w-5 animate-spin" /> Sending…</> : <><School className="h-5 w-5" /> Register my school <ArrowRight className="h-5 w-5" /></>}
          </button>
        </div>
      </form>
      <RequestStatus />
      </div>
      </div>
    </div>
  );
}
