"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Mail, Lock, Eye, EyeOff, User, GraduationCap, Shield, ArrowRight, Loader2, CheckCircle, Building2, ArrowLeft, HeartHandshake } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { fetchActionJson, friendlyActionError, withTimeoutOrThrow } from "@/lib/async-timeout";
import { validateDeliverableAuthEmail } from "@/lib/auth/email-deliverability";

type UserRole = 'student' | 'parent';

const ROLES = [
  {
    id: 'student' as UserRole,
    label: 'Existing student',
    desc: 'Activate partner-school portal access',
    icon: GraduationCap,
    gradient: 'from-blue-600 to-indigo-600',
    border: 'border-indigo-500/50',
    glow: 'shadow-indigo-500/20',
    ring: 'ring-indigo-500',
  },
  {
    id: 'parent' as UserRole,
    label: 'Parent',
    desc: "Set up family portal access",
    icon: HeartHandshake,
    gradient: 'from-rose-600 to-pink-600',
    border: 'border-rose-500/50',
    glow: 'shadow-rose-500/20',
    ring: 'ring-rose-500',
  },
  // Teachers/Admins/Schools must be provisioned by staff — not public signup.
];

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
    if (!selectedRole) { toast.error("Please select a role to continue"); return; }
    if (!selectedSchoolId) {
      toast.error("Please select your school to continue");
      return;
    }
    if (password.length < 8) { toast.error("Password must be at least 8 characters"); return; }
    const emailCheck = validateDeliverableAuthEmail(email, 'signup');
    if (!emailCheck.ok) {
      toast.error(emailCheck.message);
      return;
    }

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
        supabase.auth.signInWithPassword({ email, password }),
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
        toast.success("Parent access created. Use Parent Claim to link the learner record securely.");
        router.push('/parent-claim');
        return;
      }

      void fetch('/api/intake/signup-sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: 'student', schoolName: schools.find(s => s.id === selectedSchoolId)?.name }),
      }).catch((syncError) => console.warn('Student intake sync did not complete', syncError));

      toast.success("Partner-school portal access created successfully.");
      router.push('/dashboard');
    } catch (error: unknown) {
      console.error('Public signup failed', error);
      const message = friendlyActionError(error, '');
      if (message.includes('already registered') || message.includes('already exists')) {
        toast.error("An account with this email already exists");
      } else if (message.includes('taking longer') || message.startsWith('Your account was created')) {
        toast.error(message);
      } else {
        toast.error("We could not create the account just now. Please check your details and try again.");
      }
    } finally {
      setLoading(false);
    }
  };

  const strength = (() => {
    if (!password) return 0;
    let s = 0;
    if (password.length >= 8) s++;
    if (/[A-Z]/.test(password)) s++;
    if (/[0-9]/.test(password)) s++;
    if (/[^A-Za-z0-9]/.test(password)) s++;
    return s;
  })();

  const strengthLabel = ['', 'Weak', 'Fair', 'Good', 'Strong'];
  const strengthColor = ['', 'bg-rose-500', 'bg-amber-500', 'bg-yellow-400', 'bg-emerald-500'];

  return (
    <div className="min-h-screen bg-[#0a0a14] flex items-center justify-center px-4 py-12 relative overflow-hidden public-page-root overflow-x-clip">
      {/* Background orbs */}
      <div className="absolute top-[-15%] left-[-10%] w-[50%] h-[50%] bg-violet-700/15 rounded-full blur-[140px] pointer-events-none" />
      <div className="absolute bottom-[-15%] right-[-10%] w-[45%] h-[45%] bg-blue-700/15 rounded-full blur-[140px] pointer-events-none" />

      <div className="w-full max-w-md relative z-10">

        <div className="absolute top-4 left-4 z-50">
          <Link href="/" className="inline-flex items-center gap-2 px-4 py-2 bg-white/5 hover:bg-white/10 border border-border rounded-xl text-white/70 hover:text-white transition-all backdrop-blur-md">
            <ArrowLeft className="w-4 h-4" />
            <span className="text-sm font-medium">Back to Home</span>
          </Link>
        </div>

        {/* Logo */}
        <div className="text-center mb-8">
          <Link href="/" className="inline-flex items-center gap-2.5 group">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-violet-600 to-blue-600 flex items-center justify-center shadow-lg shadow-violet-500/30">
              <GraduationCap className="w-5 h-5 text-white" />
            </div>
            <span className="text-xl font-black text-white">Rillcod <span className="text-violet-400">Academy</span></span>
          </Link>
          <h1 className="text-3xl font-extrabold text-white mt-6">Partner-school portal access</h1>
          <p className="text-white/40 text-sm mt-1.5">For learners already registered through a Rillcod partner school</p>
        </div>

        {/* Card */}
        <div className="bg-card/90 backdrop-blur-2xl border border-border/80 rounded-3xl p-5 sm:p-8 shadow-xl">

          {/* Role selection */}
          <div className="mb-6">
            <p className="text-xs font-bold text-white/40 uppercase tracking-widest mb-3">Who needs portal access?</p>
            <div className="grid grid-cols-2 gap-2">
              {ROLES.map(r => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => handleRoleSelect(r.id)}
                  className={`relative flex flex-col items-center gap-2 p-3.5 rounded-2xl border-2 transition-all duration-200
                    ${selectedRole === r.id
                      ? `bg-gradient-to-br ${r.gradient} ${r.border} shadow-lg ${r.glow}`
                      : 'bg-white/5 border-border hover:bg-white/10 hover:border-border'}`}>
                  {selectedRole === r.id && (
                    <span className="absolute top-2 right-2">
                      <CheckCircle className="w-3.5 h-3.5 text-white" />
                    </span>
                  )}
                  <r.icon className={`w-5 h-5 ${selectedRole === r.id ? 'text-white' : 'text-white/40'}`} />
                  <span className={`text-xs font-bold ${selectedRole === r.id ? 'text-white' : 'text-white/50'}`}>{r.label}</span>
                </button>
              ))}
            </div>
          </div>

          {selectedRole && schoolsError && (
            <div role="alert" className="mb-5 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-100">
              <p className="font-semibold">The school list is unavailable right now.</p>
              <p className="mt-1 text-xs text-amber-100/70">Check your connection, then try loading it again.</p>
              <button
                type="button"
                onClick={() => void loadSchools()}
                disabled={schoolsLoading}
                className="mt-3 min-h-11 rounded-xl border border-amber-400/40 px-4 py-2 text-xs font-bold text-amber-100 transition-colors hover:bg-amber-400/10 disabled:opacity-50"
              >
                {schoolsLoading ? 'Trying again…' : 'Retry school list'}
              </button>
            </div>
          )}

          {/* Form */}
          <form onSubmit={handleSignUp} className="space-y-4">

            {/* Full name */}
            <div>
              <label className="block text-xs font-semibold text-white/40 uppercase tracking-widest mb-1.5">Full Name</label>
              <div className="relative">
                <User className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-white/25" />
                <input type="text" required value={fullName} onChange={e => setFullName(e.target.value)}
                  placeholder="Your full name"
                  className="w-full pl-10 pr-4 py-3 bg-white/5 border border-border rounded-xl text-white text-sm placeholder-muted-foreground focus:outline-none focus:border-violet-500 focus:bg-white/8 transition-all" />
              </div>
            </div>

            {/* School selector — required for students */}
            {selectedRole === 'student' && (
              <div>
                <label className="block text-xs font-semibold text-white/40 uppercase tracking-widest mb-1.5">
                  Your School <span className="text-rose-400">*</span>
                </label>
                {schoolsLoading ? (
                  <div className="flex items-center gap-2 py-3 px-4 bg-white/5 border border-border rounded-xl text-white/30 text-sm">
                    <Loader2 className="w-4 h-4 animate-spin" /> Loading schools…
                  </div>
                ) : (
                  <div className="relative">
                    <Building2 className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-white/25 pointer-events-none" />
                    <select
                      required
                      value={selectedSchoolId}
                      onChange={e => setSelectedSchoolId(e.target.value)}
                      className="w-full pl-10 pr-4 py-3 bg-white/5 border border-border rounded-xl text-sm text-white focus:outline-none focus:border-violet-500 focus:bg-white/8 transition-all appearance-none"
                    >
                      <option value="">— Select your school —</option>
                      {schools.map(s => (
                        <option key={s.id} value={s.id} className="bg-[#0a0a14] text-white">{s.name}</option>
                      ))}
                    </select>
                  </div>
                )}
                {!schoolsLoading && schools.length === 0 && (
                  <p className="text-[11px] text-amber-400/80 mt-1">No schools found. Contact your administrator.</p>
                )}
              </div>
            )}

            {/* Parent-specific fields */}
            {selectedRole === 'parent' && (
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-white/40 uppercase tracking-widest mb-1.5">
                    Child&apos;s Full Name <span className="text-white/30 font-normal normal-case">(helps admin link your account)</span>
                  </label>
                  <div className="relative">
                    <GraduationCap className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-white/25" />
                    <input type="text" value={childName} onChange={e => setChildName(e.target.value)}
                      placeholder="e.g. Amina Bello"
                      className="w-full pl-10 pr-4 py-3 bg-white/5 border border-border rounded-xl text-white text-sm placeholder-muted-foreground focus:outline-none focus:border-violet-500 focus:bg-white/8 transition-all" />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-white/40 uppercase tracking-widest mb-1.5">Child&apos;s School</label>
                  {schoolsLoading ? (
                    <div className="flex items-center gap-2 py-3 px-4 bg-white/5 border border-border rounded-xl text-white/30 text-sm">
                      <Loader2 className="w-4 h-4 animate-spin" /> Loading schools…
                    </div>
                  ) : (
                    <div className="relative">
                      <Building2 className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-white/25 pointer-events-none" />
                      <select
                        required
                        value={selectedSchoolId}
                        onChange={e => setSelectedSchoolId(e.target.value)}
                        className="w-full pl-10 pr-4 py-3 bg-white/5 border border-border rounded-xl text-sm text-white focus:outline-none focus:border-violet-500 focus:bg-white/8 transition-all appearance-none"
                      >
                        <option value="">— Select school —</option>
                        {schools.map(s => (
                          <option key={s.id} value={s.id} className="bg-[#0a0a14] text-white">{s.name}</option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
                <p className="text-[11px] text-rose-400/70 px-1">Have the learner&apos;s RC number? Parent Claim links the record immediately and safely.</p>
              </div>
            )}

            {/* Email */}
            <div>
              <label className="block text-xs font-semibold text-white/40 uppercase tracking-widest mb-1.5">{selectedRole === 'parent' ? 'Your own email (parent)' : 'Your email'}</label>
              <div className="relative">
                <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-white/25" />
                <input type="email" required value={email} onChange={e => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full pl-10 pr-4 py-3 bg-white/5 border border-border rounded-xl text-white text-sm placeholder-muted-foreground focus:outline-none focus:border-violet-500 focus:bg-white/8 transition-all" />
              </div>
            </div>

            {/* Password */}
            <div>
              <label className="block text-xs font-semibold text-white/40 uppercase tracking-widest mb-1.5">Password</label>
              <div className="relative">
                <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-white/25" />
                <input type={showPw ? "text" : "password"} required value={password} onChange={e => setPassword(e.target.value)}
                  placeholder="At least 8 characters"
                  className="w-full pl-10 pr-10 py-3 bg-white/5 border border-border rounded-xl text-white text-sm placeholder-muted-foreground focus:outline-none focus:border-violet-500 focus:bg-white/8 transition-all" />
                <button type="button" onClick={() => setShowPw(v => !v)}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 text-white/30 hover:text-white/60 transition-colors">
                  {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {/* Strength bar */}
              {password && (
                <div className="mt-2">
                  <div className="flex gap-1">
                    {[1, 2, 3, 4].map(i => (
                      <div key={i} className={`flex-1 h-1 rounded-full transition-all ${i <= strength ? strengthColor[strength] : 'bg-white/10'}`} />
                    ))}
                  </div>
                  <p className={`text-[11px] mt-1 font-semibold ${strengthColor[strength].replace('bg-', 'text-').replace('500', '400')}`}>
                    {strengthLabel[strength]}
                  </p>
                </div>
              )}
            </div>

            {/* Submit */}
            <button type="submit" disabled={loading || !selectedRole || !selectedSchoolId}
              className="w-full flex items-center justify-center gap-2 py-3.5 bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-700 hover:to-blue-700 text-white font-bold rounded-xl shadow-lg shadow-violet-500/20 transition-all disabled:opacity-50 disabled:cursor-not-allowed mt-2">
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowRight className="w-4 h-4" />}
              {loading ? 'Creating account…' : 'Create Account'}
            </button>
          </form>

          {/* Footer */}
          <p className="text-center text-sm text-white/30 mt-5">
            Already have an account?{' '}
            <Link href="/login" className="text-violet-400 hover:text-violet-300 font-semibold transition-colors">
              Sign in
            </Link>
          </p>
          <div className="mt-5 border-t border-border pt-5">
            <p className="text-center text-[10px] font-bold uppercase tracking-widest text-white/30">
              Need a different starting point?
            </p>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <Link href="/student-registration" className="rounded-xl border border-border bg-white/5 px-3 py-2.5 text-center text-xs font-bold text-white/70 hover:border-violet-500/50 hover:text-white">
                New learner registration
              </Link>
              <Link href="/parent-claim" className="rounded-xl border border-border bg-white/5 px-3 py-2.5 text-center text-xs font-bold text-white/70 hover:border-violet-500/50 hover:text-white">
                Parent Claim / result access
              </Link>
              <Link href="/summer-school" className="rounded-xl border border-border bg-white/5 px-3 py-2.5 text-center text-xs font-bold text-white/70 hover:border-violet-500/50 hover:text-white">
                Summer or special programme
              </Link>
              <Link href="/student-registration/pay-balance" className="rounded-xl border border-border bg-white/5 px-3 py-2.5 text-center text-xs font-bold text-white/70 hover:border-violet-500/50 hover:text-white">
                Continue a term payment
              </Link>
            </div>
          </div>
        </div>

        <p className="text-center text-xs text-white/20 mt-6">
          By creating an account you agree to our{' '}
          <Link href="/terms-of-service" className="underline hover:text-white/40">Terms</Link>
          {' '}and{' '}
          <Link href="/privacy-policy" className="underline hover:text-white/40">Privacy Policy</Link>
        </p>
      </div>
    </div>
  );
}
