'use client';

import { useState } from 'react';
import { SchoolClassOptions } from '@/components/classes/GradeSelect';
import { MAIN_BUTTON } from '@/components/people/PeopleList';
import { Sheet } from '@/components/people/Sheet';

export type ChildToCorrect = { leadId: string; childIndex: number; parentName: string; name: string; gender: string; grade: string; age: string };
const FIELD = 'mt-1.5 min-h-11 w-full rounded-xl border border-border bg-background px-3 text-base text-foreground sm:text-sm';

/** Parents mistype too. Staff put the child's details right before the child joins a class. */
export function CorrectChild({ child, onClose, onSaved }: { child: ChildToCorrect; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(child.name);
  const [gender, setGender] = useState(child.gender.toLowerCase());
  const [grade, setGrade] = useState(child.grade);
  const [age, setAge] = useState(child.age);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function save() {
    setBusy(true); setError('');
    try {
      const response = await fetch('/api/consent-forms/replies', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'correct', leadId: child.leadId, childIndex: child.childIndex, name, gender, grade, age }),
      });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof json.error === 'string' ? json.error : 'That did not work. Please try again.');
      onSaved();
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'That did not work. Please try again.');
      setBusy(false);
    }
  }
  return (
    <Sheet title="Correct the child" note={child.parentName} onClose={onClose} foot={<button type="button" className={`${MAIN_BUTTON} w-full`} disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save'}</button>}>
      <label className="block text-sm text-foreground">Full name<input value={name} onChange={(e) => setName(e.target.value)} className={FIELD} /></label>
      <div className="grid grid-cols-2 gap-3">
        <label className="block text-sm text-foreground">Boy or girl?
          <select value={gender} onChange={(e) => setGender(e.target.value)} className={FIELD}><option value="">Not given</option><option value="male">Boy</option><option value="female">Girl</option></select>
        </label>
        <label className="block text-sm text-foreground">Age now<input type="number" inputMode="numeric" min={3} max={25} value={age} onChange={(e) => setAge(e.target.value)} className={FIELD} /></label>
      </div>
      <label className="block text-sm text-foreground">Class in school now
        <select value={grade} onChange={(e) => setGrade(e.target.value)} className={FIELD}><option value="">Not given</option><SchoolClassOptions /></select>
      </label>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </Sheet>
  );
}
