'use client';

import { useState } from 'react';

const BOX = 'min-h-11 min-w-0 rounded-xl border border-border bg-background px-3 text-base text-foreground sm:text-sm';

/** A missing parent number is typed straight in the row. Enter saves it and moves to the next child. */
export function TypeNumber({ name, onSave }: { name: string; onSave: (phone: string, parent: string) => Promise<boolean> }) {
  const [phone, setPhone] = useState('');
  const [parent, setParent] = useState('');
  const [saving, setSaving] = useState(false);
  const fine = phone.replace(/\D/g, '').length >= 10;
  return (
    <form
      className="flex w-full flex-wrap gap-2 sm:w-auto sm:justify-end"
      onSubmit={(event) => {
        event.preventDefault();
        if (!fine || saving) return;
        const boxes = [...(event.currentTarget.closest('ul')?.querySelectorAll<HTMLInputElement>('input[type=tel]') ?? [])];
        boxes[boxes.indexOf(event.currentTarget.querySelector<HTMLInputElement>('input[type=tel]')!) + 1]?.focus();
        setSaving(true);
        void onSave(phone.trim(), parent.trim()).finally(() => setSaving(false));
      }}
    >
      <input type="tel" aria-label={`Parent number for ${name}`} placeholder="0803 123 4567" value={phone} onChange={(event) => setPhone(event.target.value)} className={`${BOX} flex-1 sm:w-40 sm:flex-none`} />
      {/* The name is asked only once there is a number to go with it. */}
      {fine && <input type="text" aria-label={`Name of the parent of ${name}`} placeholder="Parent’s name, if you know it" value={parent} onChange={(event) => setParent(event.target.value)} className={`${BOX} order-last w-full sm:order-none sm:w-56`} />}
      <button type="submit" disabled={!fine || saving} className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-xl bg-primary px-3 text-sm font-bold text-primary-foreground disabled:opacity-50">{saving ? 'Saving…' : 'Save'}</button>
    </form>
  );
}
