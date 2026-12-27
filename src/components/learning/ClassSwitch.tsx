'use client';

import { useEffect, useState } from 'react';

type Place = { class_id: string; class_name: string; home: boolean };
const KEPT = 'rillcod_learning_class';

/** Which class the learner is looking at: home, unless they chose another one of their own. */
export function useLearnerClass(homeClassId: string | null | undefined) {
  const [places, setPlaces] = useState<Place[]>([]);
  const [chosen, setChosen] = useState<string | null>(null);
  useEffect(() => {
    if (!homeClassId) return;
    let live = true;
    fetch('/api/learning/places', { cache: 'no-store' }).then((r) => r.json()).then(({ places: mine }) => {
      if (!live || !Array.isArray(mine)) return;
      setPlaces(mine);
      const kept = localStorage.getItem(KEPT);
      if (mine.some((p: Place) => p.class_id === kept)) setChosen(kept);
    }).catch(() => undefined);
    return () => { live = false; };
  }, [homeClassId]);
  const choose = (id: string) => { setChosen(id); try { localStorage.setItem(KEPT, id); } catch { /* the choice still works on this page */ } };
  return { classId: chosen ?? homeClassId ?? null, places, choose };
}

/** Shown only to a learner who has more than one class. */
export function ClassSwitch({ places, classId, choose }: { places: Place[]; classId: string | null; choose: (id: string) => void }) {
  if (places.length < 2) return null;
  return (
    <div role="group" aria-label="Choose a class" className="flex flex-wrap gap-2">
      {places.map((p) => (
        <button key={p.class_id} type="button" aria-pressed={p.class_id === classId} onClick={() => choose(p.class_id)}
          className={`min-h-11 max-w-full rounded-xl border px-4 text-left text-sm font-bold ${p.class_id === classId ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-foreground'}`}>
          {p.home ? 'School class' : p.class_name}
        </button>
      ))}
    </div>
  );
}
