"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowLeft, ArrowRight, Eye, EyeOff, Loader2 } from "lucide-react";
import { Choices, Field, boxLook, goToFirstProblem } from "@/components/forms/FormKit";
import { createClient } from "@/lib/supabase/client";
import { fetchActionJson, friendlyActionError, withTimeoutOrThrow } from "@/lib/async-timeout";
import { validateDeliverableAuthEmail } from "@/lib/auth/email-deliverability";

type UserRole = 'student' | 'parent';

export default function SignUpPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const [selectedRole, setRole] = useState<UserRole | null>(null);

  const [schools, setSchools] = useState<{ id: string; name: string }[]>([]);
  const [selectedSchoolId, setSelectedSchoolId] = useState("");
  const [schoolsLoading, setSchoolsLoading] = useState(false);
  const [schoolsError, setSchoolsError] = useState(false);
  const [childName, setChildName] = useState("");
  const [attempted, setAttempted] = useState(false);
  const [problem, setProblem] = useState("");
  const formRef = useRef<HTMLFormElement>(null);

  const emailCheck = validateDeliverableAuthEmail(email, 'signup');
  /** What still needs an answer, each beside its own box. */
  const bad: Record<'who' | 'name' | 'school' | 'email' | 'password', string | undefined> = !attempted ? { who: undefined, name: undefined, school: undefined, email: undefined, password: undefined } : {
    who: selectedRole ? undefined : 'Choose one.',
    name: fullName.trim() ? undefined : 'Type your full name.',
    school: selectedSchoolId ? undefined : 'Choose the school.',
    email: emailCheck.ok ? undefined : emailCheck.message,
    password: password.length >= 8 ? undefined : 'Use 8 letters or numbers, or more.',
  };

  const loadSchools = async () => {
    if (schools.length > 0) return;
    setSchoolsLoading(true);
    setSchoolsError(false);
    try {
      const { response, data } = await fetchActionJson<{ schools: Array<{ id: string; name: string }> }>(
        '/api/schools/public',
        {},
        'The school list is taking longer than expected. Please try again.',
      );
      if (!response.ok || !Array.isArray(data.schools)) {
        console.error('Public school list failed', { status: response.status });
        setSchoolsError(true);
        return;
      }
      setSchools(data.schools);
    } catch (error) {
      console.error('Public school list request failed', error);
      setSchoolsError(true);
    } finally {
      setSchoolsLoading(false);
    }
  };

  const handleRoleSelect = async (role: UserRole) => {
    setRole(role);
    if ((role === 'student' || role === 'parent') && schools.length === 0) {
      await loadSchools();
    }
  };

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setAttempted(true);
    setProblem('');
    if (!selectedRole || !fullName.trim() || !selectedSchoolId || password.length < 8 || !emailCheck.ok) { goToFirstProblem(formRef.current); return; }

    setLoading(true);

    try {
      const supabase = createClient();
      const { error: signUpError } = await withTimeoutOrThrow(supabase.auth.signUp({
        email: emailCheck.normalized,
        password,
        options: {
          data: {
            full_name: fullName,
            role: selectedRole,
            school_id: selectedSchoolId,
          },
        },
      }), 'Account creation is taking longer than expected. Please try again.');

      if (signUpError) throw new Error(signUpError.message);

      // Email confirmation is disabled — sign in immediately
      const { error: signInError } = await withTimeoutOrThrow(
        supabase.auth.signInWithPassword({ email: emailCheck.normalized, password }),
        'Your account was created, but sign-in is taking longer than expected. Please use the sign-in page.',
      );
      if (signInError) throw new Error(signInError.message);

      // Server places school (+ auto class for students) and activates safely.
      const { response: completeRes, data: completeJson } = await fetchActionJson<{ error: string }>('/api/auth/complete-public-signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          role: selectedRole,
          school_id: selectedSchoolId,
          full_name: fullName,
          child_name: selectedRole === 'parent' ? childName.trim() || null : null,
        }),
      }, 'Your account was created, but school access is taking longer than expected. Please sign in and try again.');
      if (!completeRes.ok) {
        console.error('Public signup placement failed', { status: completeRes.status, completeJson });
        throw new Error('Your account was created, but school access could not be linked. Please sign in again or contact support.');
      }

      if (selectedRole === 'parent') {
        void fetch('/api/intake/signup-sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ role: 'parent', childName: childName.trim() || null, schoolName: schools.find(s => s.id === selectedSchoolId)?.name }),
        }).catch((syncError) => console.warn('Parent intake sync did not complete', syncError));
        toast.success("Your account is ready. Now join it to your child.");
        router.push('/parent-claim');
        return;
      }

      void fetch('/api/intake/signup-sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: 'student', schoolName: schools.find(s => s.id === selectedSchoolId)?.name }),
      }).catch((syncError) => console.warn('Student intake sync did not complete', syncError));

      toast.success("Your account is ready.");
      router.push('/dashboard');
    } catch (error: unknown) {
      console.error('Public signup failed', error);
      const message = friendlyActionError(error, '');
      if (message.includes('already registered') || message.includes('already exists')) {
        setProblem("There is already an account with this email. Sign in instead.");
      } else if (message.includes('taking longer') || message.startsWith('Your account was created')) {
        setProblem(message);
      } else {
        setProblem("The account was not made. Check your internet, then try again.");
      }
    } finally {
      setLoading(false);
    }
  };

  const link = 'inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-2';

  return (
    <div className="min-h-screen bg-background px-4 py-6 text-foreground public-page-root sm:py-10">
      <div className="mx-auto w-full max-w-lg">
        <Link href="/" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" /> Home</Link>
        <h1 className="mt-3 text-2xl font-bold tracking-tight sm:text-3xl">Make your account</h1>
        <p className="mt-2 text-base text-muted-foreground">
          For learners who already learn with Rillcod at their school, and their parents. New here? <Link href="/student-registration" className="font-semibold text-primary underline underline-offset-2">Register a learner</Link> first.
        </p>

        <form ref={formRef} noValidate onSubmit={handleSignUp} className="mt-6 space-y-5 rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-8">
          <Choices label="Who are you?" name="who" columns={2} value={selectedRole ?? ''} onChange={(v) => void handleRoleSelect(v as UserRole)} problem={bad.who}
            options={[{ value: 'student', label: 'A learner' }, { value: 'parent', label: 'A parent' }]} />

          <Field label="Your full name" problem={bad.name}>
            <input name="fullName" value={fullName} onChange={(e) => setFullName(e.target.value)} autoComplete="name" className={boxLook(!!bad.name)} />
          </Field>

          {selectedRole === 'parent' && (
            <Field label="Your child's full name" optional hint="It helps the school know whose parent you are.">
              <input name="childName" value={childName} onChange={(e) => setChildName(e.target.value)} autoComplete="off" className={boxLook()} />
            </Field>
          )}

          {selectedRole && (schoolsError ? (
            <p role="alert" className="text-sm font-medium text-rose-700 dark:text-rose-300">
              The list of schools did not load. <button type="button" onClick={() => void loadSchools()} disabled={schoolsLoading} className="min-h-11 font-bold underline underline-offset-2">{schoolsLoading ? 'Trying…' : 'Try again'}</button>
            </p>
          ) : (
            <Field label={selectedRole === 'parent' ? "Your child's school" : 'Your school'} problem={bad.school}>
              <select name="school" value={selectedSchoolId} onChange={(e) => setSelectedSchoolId(e.target.value)} disabled={schoolsLoading} className={boxLook(!!bad.school)}>
                <option value="">{schoolsLoading ? 'Loading…' : 'Choose'}</option>
                {schools.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </Field>
          ))}

          <Field label="Your own email" problem={bad.email}>
            <input name="email" type="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" className={boxLook(!!bad.email)} />
          </Field>

          <div className="relative">
            <Field label="Make a password" problem={bad.password} hint="8 letters or numbers, or more.">
              <input name="password" type={showPw ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" className={`${boxLook(!!bad.password)} pr-14`} />
            </Field>
            <button type="button" onClick={() => setShowPw((v) => !v)} aria-label={showPw ? 'Hide the password' : 'Show the password'} className="absolute right-1 top-7 grid h-11 w-11 place-items-center text-muted-foreground">
              {showPw ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
            </button>
          </div>

          {problem && <p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm font-medium text-rose-700 dark:text-rose-300">{problem}</p>}

          <button type="submit" disabled={loading} className="inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-xl bg-primary px-6 text-base font-bold text-primary-foreground hover:opacity-90 disabled:opacity-60">
            {loading ? <><Loader2 className="h-5 w-5 animate-spin" /> Making your account…</> : <>Make my account <ArrowRight className="h-5 w-5" /></>}
          </button>
          <p className="text-sm text-muted-foreground">
            By going on you agree to our <Link href="/terms-of-service" className="underline underline-offset-2">terms</Link> and <Link href="/privacy-policy" className="underline underline-offset-2">privacy policy</Link>.
          </p>
        </form>

        <nav aria-label="Other pages" className="mt-4 flex flex-wrap gap-x-6 text-sm">
          <Link href="/login" className={link}>Sign in</Link>
          <Link href="/parent-claim" className={link}>Parent with a card number</Link>
          <Link href="/summer-school" className={link}>Special programme</Link>
          <Link href="/student-registration/pay-balance" className={link}>Pay the balance</Link>
        </nav>
      </div>
    </div>
  );
}
