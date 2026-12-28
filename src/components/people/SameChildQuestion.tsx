'use client';

export type AlreadyHere = { id: string; full_name: string };

/** A name being added is close to a learner already in the school. Only a person can say if it is the same child. */
export function SameChildQuestion({ options, sameId, different, onSame, onDifferent, onUndo, children }: {
  options: AlreadyHere[]; sameId?: string; different: boolean;
  onSame: (learner: AlreadyHere) => void; onDifferent: () => void; onUndo: () => void;
  /** Shown once "a different child" is chosen, when a reason is still wanted. */
  children?: React.ReactNode;
}) {
  const same = options.find((o) => o.id === sameId);
  const button = 'min-h-11 rounded-lg border border-amber-600/50 bg-background px-3 py-2 text-left text-sm font-semibold text-foreground md:min-h-9 md:py-1.5 md:text-xs';
  return (
    <div role="group" aria-label="Is this child already here?" className="mt-2 space-y-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-sm text-foreground md:text-xs">
      {same || different ? (
        <p>
          {same ? <>Same child as <b>{same.full_name}</b>. They keep their account and results, and join this class.</> : 'A different child. A new account will be made.'}{' '}
          <button type="button" onClick={onUndo} className="min-h-11 font-semibold text-primary underline md:min-h-0">Change</button>
        </p>
      ) : (
        <>
          <p>{options.length === 1 ? <>Is this the same child as <b>{options[0].full_name}</b>, already in this school?</> : 'Is this one of these children, already in this school?'}</p>
          <div className="flex flex-wrap gap-2">
            {options.map((o) => <button key={o.id} type="button" className={button} onClick={() => onSame(o)}>{options.length === 1 ? 'Yes, same child' : `Yes, ${o.full_name}`}</button>)}
            <button type="button" className={button} onClick={onDifferent}>No, a different child</button>
          </div>
        </>
      )}
      {different && !same && children}
    </div>
  );
}
