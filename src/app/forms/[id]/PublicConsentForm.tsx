'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { HdQrCode } from '@/components/qr/HdQrCode';
import { HD_QR_DISPLAY_PX } from '@/lib/qr/hd-qr';
import { brandContact } from '@/config/brand';
import { useContactCapture } from '@/hooks/useContactCapture';
import { fetchActionJson } from '@/lib/async-timeout';
import { SchoolClassOptions } from '@/components/classes/GradeSelect';
import { START_QUESTIONS, startingPoint } from '@/lib/consent/starting-point';
import { manualWhatsAppUrl } from '@/lib/whatsapp/approval';

interface PublicForm {
  id: string;
  access_code: string;
  title: string;
  body: string;
  form_type: string;
  due_date: string | null;
  enrollment_type: string;
  schools: { name: string } | null;
}

function bodyFee(body: string): number {
  const m = body.match(/₦([\d,]+)/);
  return m ? Math.max(parseInt(m[1].replace(/,/g, ''), 10) || 15_000, 15_000) : 0;
}
const naira = (n: number) => '₦' + n.toLocaleString('en-NG');

function formatWhatsApp(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('234')) return '+' + digits;
  return '+234' + digits.replace(/^0/, '');
}
const goodWhatsApp = (raw: string) => /^\+234\d{10}$/.test(formatWhatsApp(raw));

const EMAIL_TYPOS: Record<string, string> = {
  'gmail.con': 'gmail.com', 'gmail.cm': 'gmail.com', 'gmial.com': 'gmail.com', 'gmal.com': 'gmail.com', 'gmail.co': 'gmail.com', 'gmaill.com': 'gmail.com',
  'yaoo.com': 'yahoo.com', 'yaho.com': 'yahoo.com', 'yahoo.con': 'yahoo.com', 'yhaoo.com': 'yahoo.com', 'yaho.co': 'yahoo.com',
  'hotmial.com': 'hotmail.com', 'hotmal.com': 'hotmail.com', 'hotmail.con': 'hotmail.com', 'icolud.com': 'icloud.com', 'icoud.com': 'icloud.com',
};
function betterEmail(email: string): string | null {
  const at = email.lastIndexOf('@');
  const fix = at > 0 ? EMAIL_TYPOS[email.slice(at + 1).toLowerCase()] : undefined;
  return fix ? email.slice(0, at + 1) + fix : null;
}
const goodEmail = (email: string) => /^\S+@\S+\.\S{2,}$/.test(email.trim());

/** The class says the programme, so the parent is never asked. */
const programmeOf = (grade: string) => (/^(JSS|SS) /.test(grade) ? 'teen_developers' : 'young_innovators');

const DEVICES = [['computer', 'Computer or laptop'], ['tablet', 'Tablet'], ['phone', 'Phone'], ['none', 'None yet']] as const;
const REFERRALS = ['School (teacher / announcement)', 'Parent WhatsApp group / PTA', 'Friend or family', 'Walk-in / physical visit', 'Rillcod event or demo', 'Social media', 'Other'];

type Child = { name: string; gender: 'male' | 'female' | ''; age: string; grade: string; school: string; reading: string; computer: string; coding: string; coded_in: string };
const emptyChild = (school = ''): Child => ({ name: '', gender: '', age: '', grade: '', school, reading: '', computer: '', coding: '', coded_in: '' });
const emptyData = { parent_name: '', parent_whatsapp: '', parent_email: '', devices: [] as string[], special_notes: '', referral_source: '', agree: false, news: false };

const MAIN = 'inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-primary px-4 text-base font-semibold text-primary-foreground disabled:opacity-60';
const PLAIN = 'inline-flex min-h-11 w-full items-center justify-center rounded-xl border border-border bg-card px-4 text-sm font-semibold text-foreground';
const CARD = 'space-y-4 rounded-2xl border border-border bg-card p-4 sm:p-5';
const field = (bad: boolean) => `mt-1.5 min-h-12 w-full rounded-xl border bg-background px-3 text-base text-foreground placeholder:text-muted-foreground ${bad ? 'border-destructive' : 'border-border'}`;

function Problem({ id, show, children }: { id: string; show: boolean; children: React.ReactNode }) {
  return show ? <p id={id} data-problem className="mt-1.5 text-sm text-destructive">{children}</p> : null;
}

function Choices({ label, value, options, bad, onChange }: {
  label: string; value: string; options: ReadonlyArray<readonly [string, string]>; bad: boolean; onChange: (value: string) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label}>
      <p className="text-sm font-medium text-foreground">{label}</p>
      <div className={`mt-1.5 grid gap-2 ${options.length === 3 ? 'grid-cols-3' : 'grid-cols-2'}`}>
        {options.map(([key, text]) => (
          <button key={key} type="button" role="radio" aria-checked={value === key} onClick={() => onChange(key)}
            className={`min-h-12 rounded-xl border px-2 text-sm font-semibold ${value === key ? 'border-primary bg-primary text-primary-foreground' : bad ? 'border-destructive bg-background text-foreground' : 'border-border bg-background text-foreground'}`}>
            {text}
          </button>
        ))}
      </div>
      <Problem id={`${label}-problem`} show={bad}>Please choose one.</Problem>
    </div>
  );
}

export default function PublicConsentForm({ form, publicUrl, schoolsList = [] }: { form: PublicForm; publicUrl: string; schoolsList?: string[] }) {
  const isAssessment = form.form_type === 'assessment';
  const DRAFT = `rillcod_form2_${form.id}`;
  const returnTo = useSearchParams().get('returnTo');
  const safeReturnTo = returnTo?.startsWith('/') && !returnTo.startsWith('//') ? returnTo : null;
  const ourSchool = form.schools?.name?.trim() ?? '';
  const fee = bodyFee(form.body);

  const [sent, setSent] = useState(false);
  const [emailed, setEmailed] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [tried, setTried] = useState(false);
  const [restored, setRestored] = useState(false);
  const [noEmail, setNoEmail] = useState<'' | 'ask' | 'fine'>('');
  const [children, setChildren] = useState<Child[]>([emptyChild()]);
  const [data, setData] = useState(emptyData);
  const emailBox = useRef<HTMLInputElement>(null);

  const [daysLeft, setDaysLeft] = useState<number | null>(null);
  useEffect(() => {
    if (form.due_date) setDaysLeft(Math.ceil((new Date(form.due_date).getTime() - Date.now()) / 86_400_000));
  }, [form.due_date]);
  const closed = daysLeft !== null && daysLeft <= 0;

  const first = children[0];
  const getPayload = useCallback(() => ({
    fullName: data.parent_name, parentName: data.parent_name, email: data.parent_email, phone: data.parent_whatsapp,
    childName: first?.name || '', studentName: first?.name || '', schoolName: first?.school || ourSchool, className: first?.grade || '', grade: first?.grade || '',
    formSnapshot: { form_id: form.id, form_title: form.title, child_count: children.length },
  }), [children.length, data.parent_email, data.parent_name, data.parent_whatsapp, first?.grade, first?.name, first?.school, form.id, form.title, ourSchool]);
  const { scheduleCapture, captureOnBlur, captureSubmitted } = useContactCapture({ formType: 'consent_form', formId: form.id, formTitle: form.title, getPayload, enabled: !sent });

  // Storage can be blocked on a parent's phone. The form works the same without it.
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(DRAFT) ?? 'null');
      if (!saved?.data || !Array.isArray(saved.children) || !saved.children.length) return;
      setChildren(saved.children.map((c: Partial<Child>) => ({ ...emptyChild(), ...c })));
      setData({ ...emptyData, ...saved.data, agree: false });
      setRestored(true);
    } catch { /* start with an empty form */ }
  }, [DRAFT]);
  useEffect(() => {
    if (sent || (!data.parent_name && !data.parent_whatsapp && !first?.name)) return;
    const timer = setTimeout(() => { try { localStorage.setItem(DRAFT, JSON.stringify({ children, data })); } catch { /* nothing to keep it in */ } }, 600);
    return () => clearTimeout(timer);
  }, [DRAFT, children, data, first?.name, sent]);

  const set = <K extends keyof typeof emptyData>(key: K, value: (typeof emptyData)[K]) => { setData((d) => ({ ...d, [key]: value })); scheduleCapture(key); };
  const setChild = (at: number, change: Partial<Child>) => { setChildren((all) => all.map((c, i) => (i === at ? { ...c, ...change } : c))); if (change.name) scheduleCapture('child_name'); };

  const key = (name: string) => name.trim().toLowerCase().replace(/\s+/g, ' ');
  const twice = (at: number) => Boolean(key(children[at].name)) && children.some((c, i) => i < at && key(c.name) === key(children[at].name));
  const goodAge = (c: Child) => Number(c.age) >= 3 && Number(c.age) <= 20;
  const childDone = (c: Child, i: number) => Boolean(c.name.trim() && c.gender && c.grade && goodAge(c) && !twice(i) && (!isAssessment || (c.reading && c.computer && c.coding)));
  const emailBad = Boolean(data.parent_email.trim()) && !goodEmail(data.parent_email);
  const ready = children.every(childDone) && Boolean(data.parent_name.trim()) && goodWhatsApp(data.parent_whatsapp) && !emailBad && data.agree && !closed;
  const hint = betterEmail(data.parent_email);

  async function send(evenWithoutEmail = false) {
    if (sending) return;
    if (!ready) {
      setTried(true);
      setTimeout(() => document.querySelector('[data-problem]')?.parentElement?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 0);
      return;
    }
    if (!data.parent_email.trim() && !evenWithoutEmail && noEmail !== 'fine') { setNoEmail('ask'); return; }
    setSending(true); setError(''); captureSubmitted();
    const codedIn = children.map((c) => c.coded_in.trim()).filter(Boolean).join(', ');
    const kids = children.map((c) => ({
      name: c.name.trim(), gender: c.gender, age: c.age, class: c.grade, program: programmeOf(c.grade), school: c.school.trim() || ourSchool || undefined,
      ...(isAssessment && { reading: c.reading, computer: c.computer, coding: c.coding, coded_in: c.coded_in.trim() || undefined }),
    }));
    const whatsapp = formatWhatsApp(data.parent_whatsapp);
    const email = data.parent_email.trim().toLowerCase();
    try {
      const { response, data: json } = await fetchActionJson<{ error: string; delivery?: { email?: boolean } }>(`/api/public/consent-forms/${form.id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          child_current_school: kids[0].school,
          email: email || undefined,
          response_data: {
            child_name: kids[0].name, child_age: kids[0].age, child_gender: kids[0].gender, child_class: kids[0].class,
            program_category: kids[0].program, child_current_school: kids[0].school,
            child_count: kids.length, children: kids,
            parent_name: data.parent_name.trim(), parent_whatsapp: whatsapp, parent_email: email,
            marketing_email_consent: data.news && Boolean(email), whatsapp_consent: data.news,
            referral_source: data.referral_source || undefined,
            special_notes: data.special_notes.trim() || undefined,
            ...(fee > 0 && { fee_per_child: fee, total_amount: fee * kids.length }),
            ...(isAssessment && { prior_coding: children.some((c) => c.coding !== 'no') ? 'yes' : 'no', prior_platform: codedIn, devices: data.devices }),
          },
        }),
      }, 'This is taking longer than usual. What you wrote is saved, so please try again.');
      if (!response.ok) {
        setError(response.status < 500 && typeof json.error === 'string' ? json.error : 'We could not send the form just now. What you wrote is saved. Please try again.');
        return;
      }
      try { localStorage.removeItem(DRAFT); } catch { /* it was never kept */ }
      setEmailed(json.delivery?.email === true);
      setSent(true);
      window.scrollTo({ top: 0 });
    } catch (cause) {
      setError(cause instanceof Error && cause.message.includes('taking longer') ? cause.message : 'We could not reach Rillcod. What you wrote is saved. Check your network and try again.');
    } finally {
      setSending(false);
    }
  }

  const short = (c: Child, i: number) => c.name.trim().split(/\s+/)[0] || (children.length > 1 ? `child ${i + 1}` : 'your child');
  const names = children.map((c) => c.name.trim()).filter(Boolean);
  const nameList = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0] ?? '';

  if (sent) {
    return (
      <div className="space-y-4">
        <section className={CARD}>
          <h1 className="text-xl font-bold text-foreground">Thank you. We have your form.</h1>
          <p className="text-base text-muted-foreground">{nameList}{ourSchool ? ` · ${ourSchool}` : ''}</p>
          {isAssessment && children.map((c, i) => {
            const start = startingPoint(c, !data.devices.includes('none'));
            return start && (
              <div key={i} className="rounded-xl border border-border bg-background p-3">
                <p className="text-base font-semibold text-foreground">{short(c, i)} starts at Level {start.level}</p>
                <p className="mt-0.5 text-sm text-muted-foreground">{start.say}</p>
              </div>
            );
          })}
          <div>
            <h2 className="text-base font-semibold text-foreground">What happens next</h2>
            <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
              <li>Our team puts {children.length > 1 ? 'each child' : short(first, 0)} in the right class.</li>
              <li>We write to you on {formatWhatsApp(data.parent_whatsapp)}{data.parent_email ? ` and ${data.parent_email}` : ''} with the login.</li>
              {fee > 0 && <li>You pay nothing now. We tell you how to pay once the class is ready.</li>}
            </ul>
          </div>
          {emailed && data.parent_email && <p className="text-sm text-muted-foreground">We also sent a copy to {data.parent_email}.</p>}
          <a className={MAIN} target="_blank" rel="noopener noreferrer"
            href={manualWhatsAppUrl(brandContact.phone, `Hello Rillcod. I am ${data.parent_name.trim()}. I have just sent the form for ${nameList}${ourSchool ? ` at ${ourSchool}` : ''}.`)}>
            Say hello on WhatsApp
          </a>
          <button type="button" className={PLAIN} onClick={() => { setChildren([emptyChild(first?.school)]); setData((d) => ({ ...d, agree: false })); setTried(false); setSent(false); }}>Add another child</button>
          {safeReturnTo && <a className={PLAIN} href={safeReturnTo}>Go back to the result</a>}
        </section>
        <p className="text-center text-sm text-muted-foreground">Any question? Call {brandContact.phone} or write to {brandContact.email}.</p>
      </div>
    );
  }

  const agreement = (fee > 0 && children.length > 1 ? form.body.replace(/₦[\d,]+/, naira(fee * children.length)) : form.body)
    .replace(/_{3,}(\s*\(parent\/guardian name\))?/gi, data.parent_name.trim() || '(your name)');

  return (
    <form noValidate onSubmit={(e) => { e.preventDefault(); void send(); }} className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold text-foreground">{isAssessment ? 'Tell us about your child' : 'Register your child'}</h1>
        <p className="mt-1 text-base text-muted-foreground">
          {isAssessment ? 'So we can start them at the right place. It takes about two minutes.' : 'It takes about two minutes.'}
        </p>
        {daysLeft !== null && (
          <p className={`mt-2 text-sm font-semibold ${closed ? 'text-destructive' : 'text-foreground'}`}>
            {closed ? 'This form has closed. Please message us below.' : daysLeft === 1 ? 'Today is the last day.' : `Send it by ${new Date(form.due_date!).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}.`}
          </p>
        )}
      </div>

      {restored && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-1.5">
          <p className="text-sm text-foreground">We kept what you wrote.</p>
          <button type="button" className="min-h-11 shrink-0 text-sm font-semibold text-primary underline"
            onClick={() => { try { localStorage.removeItem(DRAFT); } catch { /* it was never kept */ } setChildren([emptyChild()]); setData(emptyData); setRestored(false); setTried(false); }}>
            Start again
          </button>
        </div>
      )}

      <section className={CARD}>
        <h2 className="text-lg font-semibold text-foreground">You</h2>
        <label className="block text-sm font-medium text-foreground">Your WhatsApp number
          <input type="tel" inputMode="tel" autoComplete="tel" value={data.parent_whatsapp} onChange={(e) => set('parent_whatsapp', e.target.value)} onBlur={captureOnBlur}
            aria-invalid={tried && !goodWhatsApp(data.parent_whatsapp)} placeholder="Example: 0803 123 4567" className={field(tried && !goodWhatsApp(data.parent_whatsapp))} />
          <Problem id="phone-problem" show={tried && !goodWhatsApp(data.parent_whatsapp)}>Write all 11 numbers, like 0803 123 4567.</Problem>
        </label>
        <label className="block text-sm font-medium text-foreground">Your name
          <input autoComplete="name" value={data.parent_name} onChange={(e) => set('parent_name', e.target.value)} onBlur={captureOnBlur}
            aria-invalid={tried && !data.parent_name.trim()} className={field(tried && !data.parent_name.trim())} />
          <Problem id="name-problem" show={tried && !data.parent_name.trim()}>Please write your name.</Problem>
        </label>
        <div>
          <label className="block text-sm font-medium text-foreground">Your email
            <input ref={emailBox} type="email" inputMode="email" autoComplete="email" value={data.parent_email} onChange={(e) => { set('parent_email', e.target.value); setNoEmail(''); }} onBlur={captureOnBlur}
              aria-invalid={tried && emailBad} className={field(tried && emailBad)} />
            <span className="mt-1.5 block text-sm font-normal text-muted-foreground">You will use it to see results online.</span>
            <Problem id="email-problem" show={tried && emailBad}>This email does not look complete.</Problem>
          </label>
          {hint && (
            <button type="button" onClick={() => set('parent_email', hint)} className="mt-1 min-h-11 text-left text-sm font-semibold text-primary underline">Did you mean {hint}?</button>
          )}
        </div>
      </section>

      {children.map((child, i) => (
        <section key={i} className={CARD}>
          <div className="flex min-h-8 items-center justify-between gap-3">
            <h2 className="text-lg font-semibold text-foreground">{children.length > 1 ? `Child ${i + 1}` : 'Your child'}</h2>
            {children.length > 1 && <button type="button" onClick={() => setChildren((all) => all.filter((_, at) => at !== i))} className="min-h-11 text-sm font-semibold text-muted-foreground underline">Remove</button>}
          </div>
          <label className="block text-sm font-medium text-foreground">Full name
            <input autoComplete="off" value={child.name} onChange={(e) => setChild(i, { name: e.target.value })} aria-invalid={tried && (!child.name.trim() || twice(i))}
              placeholder="Name and surname" className={field(tried && (!child.name.trim() || twice(i)))} />
            <Problem id={`child-${i}`} show={twice(i) || (tried && !child.name.trim())}>{twice(i) ? 'You have already added this child.' : 'Please write the name.'}</Problem>
          </label>
          <Choices label="Boy or girl?" value={child.gender} options={[['male', 'Boy'], ['female', 'Girl']]} bad={tried && !child.gender} onChange={(v) => setChild(i, { gender: v as Child['gender'] })} />
          <div className="grid grid-cols-[1fr_6rem] gap-3">
            <label className="block text-sm font-medium text-foreground">Class in school
              <select value={child.grade} onChange={(e) => setChild(i, { grade: e.target.value })} aria-invalid={tried && !child.grade} className={field(tried && !child.grade)}>
                <option value="">Choose</option>
                <SchoolClassOptions />
              </select>
              <Problem id={`class-${i}`} show={tried && !child.grade}>Please choose.</Problem>
            </label>
            <label className="block text-sm font-medium text-foreground">Age
              <input type="number" inputMode="numeric" min={3} max={20} value={child.age} onChange={(e) => setChild(i, { age: e.target.value })} aria-invalid={tried && !goodAge(child)} className={field(tried && !goodAge(child))} />
              <Problem id={`age-${i}`} show={tried && !goodAge(child)}>3 to 20</Problem>
            </label>
          </div>
          {ourSchool ? (
            <details open={child.school ? true : undefined}>
              <summary className="flex min-h-11 cursor-pointer items-center text-sm text-muted-foreground underline">Not at {ourSchool}?</summary>
              <label className="block text-sm font-medium text-foreground">Which school?
                <input list="schools" value={child.school} onChange={(e) => setChild(i, { school: e.target.value })} className={field(false)} />
              </label>
            </details>
          ) : (
            <label className="block text-sm font-medium text-foreground">School
              <input list="schools" value={child.school} onChange={(e) => setChild(i, { school: e.target.value })} className={field(false)} />
            </label>
          )}
          {isAssessment && (
            <div className="space-y-4 border-t border-border pt-4">
              {START_QUESTIONS.map((q) => (
                <Choices key={q.key} label={q.ask(short(child, i))} value={child[q.key]} options={q.answers} bad={tried && !child[q.key]} onChange={(v) => setChild(i, { [q.key]: v })} />
              ))}
              {(child.coding === 'help' || child.coding === 'yes') && (
                <label className="block text-sm font-medium text-foreground">What did they use? (if you know)
                  <input value={child.coded_in} onChange={(e) => setChild(i, { coded_in: e.target.value })} placeholder="Scratch, Python" className={field(false)} />
                </label>
              )}
            </div>
          )}
        </section>
      ))}
      <datalist id="schools">{schoolsList.map((s) => <option key={s} value={s} />)}</datalist>
      {children.length < 6 && <button type="button" onClick={() => setChildren((all) => [...all, emptyChild(all[0]?.school)])} className={PLAIN}>Add another child</button>}

      {isAssessment && (
        <section className={CARD}>
          <h2 className="text-lg font-semibold text-foreground">At home</h2>
          <div role="group" aria-label="What can they use at home?">
            <p className="text-sm font-medium text-foreground">What can they use at home?</p>
            <div className="mt-1.5 grid grid-cols-2 gap-2">
              {DEVICES.map(([value, text]) => {
                const on = data.devices.includes(value);
                return (
                  <button key={value} type="button" aria-pressed={on} className={`min-h-12 rounded-xl border px-2 text-sm font-semibold ${on ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background text-foreground'}`}
                    onClick={() => set('devices', value === 'none' ? (on ? [] : ['none']) : on ? data.devices.filter((d) => d !== value) : [...data.devices.filter((d) => d !== 'none'), value])}>
                    {text}
                  </button>
                );
              })}
            </div>
          </div>
          <label className="block text-sm font-medium text-foreground">Anything the teacher should know? (you can leave this)
            <textarea rows={2} value={data.special_notes} onChange={(e) => set('special_notes', e.target.value)} className={`${field(false)} py-3`} />
          </label>
        </section>
      )}

      <section className={CARD}>
        <h2 className="text-lg font-semibold text-foreground">Please read and agree</h2>
        <p className="whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground">{agreement}</p>
        {fee > 0 && <p className="text-sm font-semibold text-foreground">You pay nothing on this form.</p>}
        <div>
          <label className="flex min-h-11 cursor-pointer items-center gap-3 text-base text-foreground">
            <input type="checkbox" checked={data.agree} onChange={(e) => set('agree', e.target.checked)} aria-invalid={tried && !data.agree} className="h-6 w-6 shrink-0 accent-primary" />
            I agree, and what I wrote is true.
          </label>
          <Problem id="agree-problem" show={tried && !data.agree}>Please tick this to send the form.</Problem>
        </div>
        <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-muted-foreground">
          <input type="checkbox" checked={data.news} onChange={(e) => set('news', e.target.checked)} className="h-6 w-6 shrink-0 accent-primary" />
          Also send me news about classes on WhatsApp and email. You can stop it any time.
        </label>
        <label className="block text-sm font-medium text-foreground">How did you hear about us? (you can leave this)
          <select value={data.referral_source} onChange={(e) => set('referral_source', e.target.value)} className={field(false)}>
            <option value="">Choose</option>
            {REFERRALS.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
        </label>
      </section>

      {noEmail === 'ask' ? (
        <section role="alertdialog" aria-label="No email yet" className={CARD}>
          <p className="text-base text-foreground">You have not added an email. Without one you cannot see results online.</p>
          <button type="button" className={MAIN} onClick={() => { setNoEmail(''); emailBox.current?.focus(); }}>Add my email</button>
          <button type="button" className={PLAIN} disabled={sending} onClick={() => { setNoEmail('fine'); void send(true); }}>I have no email. Send the form</button>
        </section>
      ) : (
        <div className="space-y-2">
          {error && <p role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">{error}</p>}
          {tried && !ready && !closed && <p role="alert" className="text-center text-sm text-destructive">Some answers are missing. They are marked in red.</p>}
          <button type="submit" disabled={sending || closed} className={MAIN}>{sending ? 'Sending…' : 'Send the form'}</button>
        </div>
      )}

      <details className="text-center">
        <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm text-muted-foreground underline">Share this form with another parent</summary>
        <div className="flex flex-col items-center gap-2 py-3">
          <div className="rounded-2xl bg-white p-4"><HdQrCode value={publicUrl} size={HD_QR_DISPLAY_PX} /></div>
          <p className="text-sm text-muted-foreground">Scan it, or type <span className="font-mono font-semibold text-foreground">{form.access_code}</span> at rillcod.com/consent</p>
        </div>
      </details>
      <p className="pb-4 text-center text-sm text-muted-foreground">Any question? Call {brandContact.phone}</p>
    </form>
  );
}
