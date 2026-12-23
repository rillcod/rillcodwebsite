'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { XMarkIcon } from '@/lib/icons';
import { joiningRange, type CanonicalBand } from '@/lib/classes/naming';
import type { ClassLearner } from '@/lib/classes/add-learners';
import { AddLearners, type CarryOver, type SchoolLearner } from '@/components/classes/AddLearners';

type ClassRow = { name?: string | null };
type Loaded = {
  name: string;
  places: number | null;
  band: CanonicalBand | null;
  roster: ClassLearner[];
  school: SchoolLearner[];
  classes: Array<{ id: string; name: string; band: CanonicalBand | null }>;
  mayTake: boolean;
};

const bandOf = joiningRange;

/** Opens over the class page, so nothing is reloaded and the class is still there on closing. */
export function AddLearnersWindow({ classId: firstClass, className, carry, onClose }: {
  classId: string;
  className: string;
  /** Owned by the page, so names typed but not added are still there if the window is opened again. */
  carry: CarryOver;
  onClose: () => void;
}) {
  const [classId, setClassId] = useState(firstClass);
  const [loaded, setLoaded] = useState<Record<string, Loaded>>({});
  const [problem, setProblem] = useState('');
  const panelRef = useRef<HTMLDivElement | null>(null);
  const data = loaded[classId];

  const load = useCallback(async () => {
    setProblem('');
    try {
      const res = await fetch(`/api/classes/${classId}/enroll`, { cache: 'no-store' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.class_info) throw new Error(json.error || 'This class could not be opened.');
      const cls = json.class_info;
      setLoaded((prev) => ({
        ...prev,
        [classId]: {
          name: cls.name || 'This class',
          places: cls.max_students || null,
          band: bandOf(cls),
          roster: json.roster ?? [],
          school: json.students ?? [],
          classes: (json.school_classes ?? []).map((c: ClassRow & { id: string; name: string }) => ({ id: c.id, name: c.name, band: bandOf(c) })),
          mayTake: json.may_take === true,
        },
      }));
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'This class could not be opened.');
    }
  }, [classId]);

  useEffect(() => { void load(); }, [load]);

  const close = useCallback(() => { if (!carry.busy) onClose(); }, [carry, onClose]);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const scroll = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    panelRef.current?.focus();
    return () => {
      document.body.style.overflow = scroll;
      before?.focus?.();
    };
  }, []);

  // A phone keyboard covers the bottom of the page. Fit the window to what can still be seen.
  const [seen, setSeen] = useState<{ height: number; top: number } | null>(null);
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) return;
    const fit = () => setSeen(window.innerWidth < 1024 && view.scale < 1.05 && window.innerHeight - view.height > 120 ? { height: view.height, top: view.offsetTop } : null);
    fit();
    view.addEventListener('resize', fit);
    view.addEventListener('scroll', fit);
    return () => { view.removeEventListener('resize', fit); view.removeEventListener('scroll', fit); };
  }, []);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.stopPropagation(); close(); }
    if (e.key !== 'Tab' || !panelRef.current) return;
    // Keep the Tab key inside the window.
    const stops = [...panelRef.current.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], select, textarea, input:not([type="file"])')].filter((el) => el.offsetParent);
    const first = stops[0];
    const last = stops[stops.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
  };

  const name = data?.name ?? className;
  const inClass = data?.roster.length ?? 0;
  return createPortal(
    <div className={`fixed inset-0 z-[230] flex bg-black/50 ${seen ? '' : 'sm:p-6'}`} onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-learners-title"
        tabIndex={-1}
        onKeyDown={onKeyDown}
        data-keyboard={seen ? 'open' : undefined}
        style={seen ? { height: seen.height, marginTop: seen.top, marginBottom: 0 } : undefined}
        className="group/window m-auto flex h-dvh w-full flex-col overflow-hidden bg-card text-foreground outline-none sm:h-[min(44rem,100%)] sm:max-w-5xl sm:rounded-2xl sm:border sm:border-border"
      >
        <header className="flex shrink-0 items-center gap-3 border-b border-border px-4 py-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
          <div className="min-w-0 flex-1 sm:flex sm:items-center sm:gap-4">
            <h2 id="add-learners-title" className="shrink-0 group-data-[keyboard=open]/window:sr-only text-base font-black sm:text-lg">Add learners</h2>
            <div className="flex min-w-0 items-center gap-3 text-sm text-muted-foreground">
              {data && data.classes.length > 1 ? (
                <select
                  aria-label="Class to add to"
                  value={classId}
                  onChange={(e) => setClassId(e.target.value)}
                  className="min-h-10 min-w-0 flex-1 max-w-md truncate rounded-lg border border-border bg-background px-2 font-bold text-foreground"
                >
                  {!data.classes.some((c) => c.id === classId) && <option value={classId}>{name}</option>}
                  {data.classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              ) : <span className="flex min-h-10 min-w-0 items-center truncate font-bold text-foreground">{name}</span>}
              {data && <span className="shrink-0">{data.places ? `${inClass} of ${data.places}` : inClass}<span className="hidden sm:inline"> in class</span></span>}
            </div>
          </div>
          <button type="button" onClick={close} aria-label="Close" className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-foreground hover:bg-muted">
            <XMarkIcon className="h-6 w-6" />
          </button>
        </header>
        {problem && (
          <p role="alert" className="shrink-0 border-b border-border px-4 py-3 text-sm">
            {problem}{' '}
            <button type="button" onClick={() => void load()} className="font-bold text-primary hover:underline">Try again</button>
          </p>
        )}
        <AddLearners
          key={classId}
          classId={classId}
          className={name}
          band={data?.band ?? null}
          keyboardOpen={Boolean(seen)}
          school={data?.school ?? NONE}
          roster={data?.roster ?? NONE}
          seatsLeft={data?.places ? Math.max(0, data.places - inClass) : Infinity}
          mayTake={data?.mayTake ?? false}
          loading={!data}
          carry={carry}
          otherClasses={data?.classes.filter((c) => c.id !== classId) ?? []}
          onOpenClass={setClassId}
          onClose={close}
          onChanged={load}
        />
      </div>
    </div>,
    document.body,
  );
}

const NONE: SchoolLearner[] = [];
