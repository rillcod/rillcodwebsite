'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { LOGIN_WORD, loginTone, MAIN_BUTTON, PLAIN_BUTTON, type PersonRow } from './PeopleList';
import { Sheet } from './Sheet';
import type { SendAction } from './SendLogin';

export type Person = PersonRow & {
  program: string; source: string; status: string; registered: string | null; href: string;
  parentEmail?: string | null; siblingNames?: string[]; accountPhone?: string; batches?: string[];
  /** The learner's row in the register; sending a login goes by this, not by the account. */
  studentRowId?: string | null;
  enrolment?: string | null; paid?: 'paid' | 'partially_paid' | null;
};
type Does = {
  send: (action: SendAction) => void; edit: () => void; choosePassword: () => void; remove: () => void;
  showPassword: () => void; printCard: () => void; copyLogin: () => void; copy: (text: string, said: string) => void; copyDetails: () => void;
};

const Part = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="space-y-2 rounded-xl border border-border bg-background p-3"><h3 className="font-bold text-foreground">{title}</h3>{children}</section>
);

/** Everything about one person, and everything that can be done for them. */
export function PersonPanel({ person, admin, self, seesPasswords, password, does, onClose, registeredOn }: {
  person: Person; admin: boolean; self: boolean; seesPasswords: boolean;
  /** Undefined until asked for; null when none is saved. */
  password: string | null | undefined; does: Does; onClose: () => void; registeredOn: string;
}) {
  const learner = person.type === 'Student';
  const live = person.login === 'on' || person.login === 'off';
  const wa = String(person.phone || '').replace(/\D/g, '');
  const search = `?search=${encodeURIComponent(person.email || person.name)}`;
  return (
    <Sheet title={person.name || 'No name'} note={[person.type, person.klass, person.school].filter(Boolean).join(' · ')} onClose={onClose}>
      {person.login && (
        <Part title="Login">
          <p className="flex flex-wrap gap-x-3 font-semibold">
            <span className={loginTone(person.login)}>{LOGIN_WORD[person.login]}</span>
            {person.mail === 'sent' && <span className="text-muted-foreground">Login email sent</span>}
            {person.mail === 'failed' && <span className="text-rose-800 dark:text-rose-300">Login email failed</span>}
          </p>
          {person.email && <button type="button" onClick={() => does.copy(person.email, 'Email copied')} className="min-h-11 break-all text-left font-semibold text-foreground hover:underline">{person.email}</button>}
          {learner && live && seesPasswords && (password === undefined
            ? <div><button type="button" onClick={does.showPassword} className={PLAIN_BUTTON}>Show password</button></div>
            : password ? <button type="button" onClick={() => does.copy(password, 'Password copied')} className={`${PLAIN_BUTTON} font-mono`}>{password}</button>
              : <p className="text-muted-foreground">No password is saved. Give a new one below.</p>)}
          <div className="flex flex-wrap gap-2">
            {admin && learner && person.studentRowId && (person.login === 'none'
              ? <button type="button" onClick={() => does.send('activate')} className={MAIN_BUTTON}>Make login and send</button>
              : <><button type="button" onClick={() => does.send('send')} className={MAIN_BUTTON}>Send login</button><button type="button" onClick={() => does.send('resend')} className={PLAIN_BUTTON}>New password and send</button></>)}
            {admin && live && <button type="button" onClick={does.choosePassword} className={PLAIN_BUTTON}>Choose a password</button>}
            {live && person.email && <button type="button" onClick={does.copyLogin} className={PLAIN_BUTTON}>Copy login</button>}
            {learner && live && seesPasswords && <button type="button" onClick={does.printCard} className={PLAIN_BUTTON}>Print card</button>}
          </div>
        </Part>
      )}

      <Part title={learner ? 'Family' : 'Contact'}>
        {learner && (person.parentLinked
          ? <p className="font-semibold text-emerald-800 dark:text-emerald-300">Parent: {person.parentName || 'linked'}{person.siblingNames?.length ? `. Brothers and sisters: ${person.siblingNames.join(', ')}` : ''}</p>
          : <p className="font-semibold text-amber-900 dark:text-amber-300">No parent linked{person.parentName ? `. Name on file: ${person.parentName}` : ''}</p>)}
        {!learner && Boolean(person.familyChildren?.length) && <p className="font-semibold text-foreground">Children: {person.familyChildren!.join(', ')}</p>}
        {!learner && !person.login && person.parentName && <p>Parent: {person.parentName}{person.siblingNames?.length ? `. Other children: ${person.siblingNames.join(', ')}` : ''}</p>}
        {!person.login && person.email && <button type="button" onClick={() => does.copy(person.email, 'Email copied')} className="min-h-11 break-all text-left font-semibold hover:underline">{person.email}</button>}
        <div className="flex flex-wrap gap-2">
          {person.phone ? <a href={`tel:${person.phone}`} className={PLAIN_BUTTON}>{person.phone}</a> : <span className="text-muted-foreground">No phone saved.</span>}
          {wa && <a href={`https://wa.me/${wa.startsWith('0') ? `234${wa.slice(1)}` : wa}`} target="_blank" rel="noopener noreferrer" className={PLAIN_BUTTON}>WhatsApp</a>}
          {learner && person.rcCode && !person.parentLinked && <button type="button" onClick={() => does.copy(`${window.location.origin}/parent-claim?code=${encodeURIComponent(person.rcCode!)}`, 'Parent link copied')} className={PLAIN_BUTTON}>Copy parent link</button>}
          {admin && (person.type === 'Parent' || person.type === 'Teacher') && live && <Link href={`/dashboard/card-studio?mode=issuance&type=${person.type.toLowerCase()}&q=${encodeURIComponent(person.name || person.email)}`} className={PLAIN_BUTTON}>Print card</Link>}
          {admin && person.type === 'Parent' && <Link href={`/dashboard/parents${search}`} className={PLAIN_BUTTON}>Children and access</Link>}
          {admin && person.type === 'Teacher' && <Link href={`/dashboard/teachers${search}`} className={PLAIN_BUTTON}>Schools and classes</Link>}
        </div>
      </Part>

      <Part title="Record">
        {person.startingPoint && <p className="font-semibold text-foreground">Starts at Level {person.startingPoint.level}.{person.startingPoint.tips?.length ? ` ${person.startingPoint.tips.join(' ')}` : ''}</p>}
        <p className="text-muted-foreground">{[
          person.login ? null : person.status, person.source && person.source !== '—' ? `Came from: ${person.source}` : null, `Registered ${registeredOn}`, person.program,
          person.sessionStatus === 'confirmed_current' ? 'Here this year' : person.sessionStatus === 'carryover_unconfirmed' ? 'Not checked yet this year' : person.sessionStatus === 'withdrawn' ? 'Left' : null,
          person.paid === 'paid' ? 'Paid' : person.paid ? 'Part paid' : null,
        ].filter(Boolean).join(' · ')}</p>
        <div className="flex flex-wrap gap-2">
          {learner || !person.login ? <Link href={person.href} className={PLAIN_BUTTON}>Open record</Link> : null}
          {person.rcCode && <button type="button" onClick={() => does.copy(person.rcCode!, 'Card code copied')} className={`${PLAIN_BUTTON} font-mono`}>{person.rcCode}</button>}
          {person.rcCode && <a href={`/result-check/${encodeURIComponent(person.rcCode)}?via=qr`} target="_blank" rel="noopener noreferrer" className={PLAIN_BUTTON}>Result</a>}
          {admin && learner && live && <Link href={`/dashboard/reports/builder?student=${encodeURIComponent(person.id)}`} className={PLAIN_BUTTON}>Write report</Link>}
          {admin && learner && person.studentRowId && person.enrolment === 'special' && <>
            <button type="button" onClick={() => does.send('receipt')} className={PLAIN_BUTTON}>Send receipt</button>
            <button type="button" onClick={() => does.send('balance')} className={PLAIN_BUTTON}>Send balance</button>
          </>}
          <button type="button" onClick={does.copyDetails} className={PLAIN_BUTTON}>Copy details</button>
          {admin && live && <button type="button" onClick={does.edit} className={PLAIN_BUTTON}>Edit account</button>}
          {admin && live && !self && <button type="button" onClick={does.remove} className={`${PLAIN_BUTTON} text-rose-800 dark:text-rose-300`}>Remove</button>}
        </div>
      </Part>
    </Sheet>
  );
}
