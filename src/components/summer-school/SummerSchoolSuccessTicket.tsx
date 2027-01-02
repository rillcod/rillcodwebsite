'use client';

import { useRef } from 'react';
import Link from 'next/link';
import { Check, Clock, Printer } from 'lucide-react';
import type { SummerSuccessInfo } from '@/hooks/useSummerSchoolRegistration';
import { formatNairaAmount } from '@/lib/summer-school/bank-transfer-amount';
import { suggestNextProgramme } from '@/lib/special-programs/learner-path';
import { printElements } from '@/lib/print/print-element';
import { sayDue } from '@/lib/special-programs/small-group';

type Props = {
  successInfo: SummerSuccessInfo;
  whatsappGroupLink?: string | null;
  variant?: 'page' | 'popup';
  onRegisterAnother: () => void;
  learnerAge?: number | null;
  learnerGrade?: string | null;
  programmeTitle?: string;
  /** When this programme runs, from its own record. */
  dates?: string;
};

/** What a family sees after registering: where things stand, and what happens next. */
export function SummerSchoolSuccessTicket({
  successInfo,
  whatsappGroupLink,
  variant = 'page',
  onRegisterAnother,
  learnerAge,
  learnerGrade,
  programmeTitle = 'the special programme',
  dates,
}: Props) {
  const slip = useRef<HTMLDivElement>(null);
  if (successInfo.freeLesson) {
    return (
      <div className="space-y-4">
        <h3 className="text-xl font-bold text-foreground">{successInfo.studentName}&apos;s free lesson is booked</h3>
        <p className="text-lg font-semibold text-foreground">{successInfo.freeLesson} <span className="block text-base font-normal text-muted-foreground">Nigerian time</span></p>
        <p className="text-base text-muted-foreground">We will send the link to your WhatsApp before it starts. There is nothing to pay.</p>
        <button type="button" onClick={onRegisterAnother} className="min-h-12 rounded-xl border border-border px-5 text-sm font-semibold text-foreground">Add another child</button>
      </div>
    );
  }
  if (successInfo.waiting) {
    return (
      <div className="space-y-4">
        <h3 className="text-xl font-bold text-foreground">{successInfo.studentName} is on the waiting list</h3>
        <p className="text-base text-muted-foreground">You have not paid anything. {successInfo.waitingForTime ? 'We will write to you on WhatsApp when a lesson time opens that suits you.' : `We will write to you on WhatsApp when a place opens in ${programmeTitle}, or when the next group starts.`}</p>
        <button type="button" onClick={onRegisterAnother} className="min-h-12 rounded-xl border border-border px-5 text-sm font-semibold text-foreground">Add another child</button>
      </div>
    );
  }
  const isBank = successInfo.method === 'bank_transfer';
  const paid = successInfo.paymentVerified === true;
  const balance = typeof successInfo.balanceDue === 'number' ? successInfo.balanceDue : 0;
  const emailFailed = successInfo.paymentEmailSent === false;
  const next = suggestNextProgramme(learnerAge ?? null, learnerGrade);
  const status = paid ? 'Paid' : isBank ? 'We are checking your transfer' : 'Not paid yet';
  const rows: Array<[string, string]> = [
    ['Learner', successInfo.studentName],
    ['Joining', programmeTitle],
    ...(dates ? [['Dates', dates] as [string, string]] : []),
    ...(successInfo.amountPaid ? [[paid ? 'Amount paid' : 'Amount', formatNairaAmount(successInfo.amountPaid)] as [string, string]] : []),
    ...(balance > 0 ? [['Left to pay', formatNairaAmount(balance)] as [string, string]] : []),
    ['Payment', status],
    ['Reference', successInfo.reference],
  ];

  return (
    <div className="space-y-6">
      <div ref={slip}>
        <div className="space-y-4 rounded-2xl border border-border bg-card p-5 sm:p-6">
          <div className="flex items-start gap-3">
            <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-full ${paid ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400' : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'}`}>
              {paid ? <Check className="h-6 w-6" /> : <Clock className="h-6 w-6" />}
            </span>
            <div>
              <h3 className="text-xl font-bold text-foreground">{paid ? `${successInfo.studentName} has a place` : `${successInfo.studentName}'s registration is saved`}</h3>
              <p className="mt-1 text-sm text-muted-foreground">
                {paid
                  ? 'The payment is confirmed. The login details are on their way to your email.'
                  : isBank
                    ? 'We check your transfer first. Then the login details are sent to your email.'
                    : 'The place is held once the fee is paid. Use the payment link in your email.'}
              </p>
            </div>
          </div>
          <dl className="divide-y divide-border border-t border-border">
            {rows.map(([name, value]) => (
              <div key={name} className="flex items-baseline justify-between gap-4 py-2 text-sm">
                <dt className="shrink-0 text-muted-foreground">{name}</dt>
                <dd className="min-w-0 break-words text-right font-semibold text-foreground">{value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>

      {emailFailed && (
        <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-foreground">
          Your registration is saved, but our email did not reach you. Please send us the reference above so we can help.
        </p>
      )}
      {balance > 0 && (
        <p className="text-sm text-muted-foreground">
          Please pay the remaining {formatNairaAmount(balance)}{successInfo.balanceDueOn ? ` by ${sayDue(successInfo.balanceDueOn)}` : ''}. <Link href="/summer-school/pay-balance" className="font-semibold text-primary underline underline-offset-2">Pay the balance</Link>
        </p>
      )}
      {whatsappGroupLink && (
        <a href={whatsappGroupLink} target="_blank" rel="noopener noreferrer" className="flex min-h-12 items-center justify-center rounded-xl bg-emerald-700 px-5 text-sm font-bold text-white hover:bg-emerald-800">
          Join the WhatsApp group
        </a>
      )}
      <div className="grid gap-2 sm:grid-cols-2">
        <button type="button" onClick={onRegisterAnother} className="min-h-12 rounded-xl bg-primary px-5 text-sm font-bold text-primary-foreground">Register another child</button>
        <button type="button" onClick={() => { if (slip.current) printElements([slip.current], { title: `Registration - ${successInfo.studentName}` }); }} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-border px-5 text-sm font-semibold text-foreground">
          <Printer className="h-4 w-4" /> Print this
        </button>
      </div>
      {variant === 'page' && (
        <p className="border-t border-border pt-4 text-sm text-muted-foreground">
          After this programme, a good next step is <strong className="text-foreground">{next.programme}</strong>. <Link href="/student-registration" className="font-semibold text-primary underline underline-offset-2">See term classes</Link>
        </p>
      )}
    </div>
  );
}
