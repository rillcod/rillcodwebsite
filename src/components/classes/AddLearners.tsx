'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { ArrowPathIcon, CheckCircleIcon, ChevronDownIcon, XMarkIcon } from '@/lib/icons';
import { bandCoversGrade, canonicalGrade, joiningRange, SINGLE_GRADES, type CanonicalBand } from '@/lib/classes/naming';
import { gradeStep, gradeThatFits, homesFor, looksUntidy, NEW_LEARNER, phonesInList, planAdditions, readTypedLine, splitTypedNames, suggestLearners, type AddRow, type ClassLearner, type SchoolClass } from '@/lib/classes/add-learners';
import { printClassCards } from '@/lib/cards/class-cards';
import { GradeSelect } from '@/components/classes/GradeSelect';
import { extractDocumentText } from '@/lib/files/extract-document-text';

export type SchoolLearner = ClassLearner & {
  email?: string | null;
  section_class?: string | null;
  is_feeder_promotion?: boolean;
};

/** What must survive when the teacher goes on to the next class: names not yet used, and new logins. */
export type CarryOver = { text: string; logins: Added[]; busy: boolean; changed: boolean };
export type Added = { id: string; name: string; grade: string | null; isNew: boolean; email?: string; password?: string | null };
type Before = { id: string; name: string; /** The class they were just put in. */ to: string; classId: string | null; grade: string | null; arm?: string | null };
type Result = { /** How many went to each class, when there was more than one. */ where: Array<{ name: string; count: number }>; added: Added[]; problems: string[]; before: Before[] };

const count = (n: number) => `${n} learner${n === 1 ? '' : 's'}`;

async function send(url: string, method: string, body: object) {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json?.error || 'Something went wrong. Please try again.');
  return json;
}

export function AddLearners({ classId, className, band, keyboardOpen = false, school: everyone, roster: inClass, seatsLeft, mayTake, carry, otherClasses, loading, onClose, onChanged }: {
  classId: string;
  className: string;
  band: CanonicalBand | null;
  /** The phone keyboard is up, so only the box and its answers are shown. */
  keyboardOpen?: boolean;
  school: SchoolLearner[];
  roster: ClassLearner[];
  seatsLeft: number;
  mayTake: boolean;
  carry: CarryOver;
  otherClasses: SchoolClass[];
  /** The school's learners are still on their way. Typing can start already. */
  loading: boolean;
  onClose: () => void;
onChanged: () => Promise<void>;
}) {
  const [text, setText] = useState(carry.text);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [hints, setHints] = useState<Record<string, string[]>>({});
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  /** Chosen from the suggestions, so shown at the top of the list. */
  const [picked, setPicked] = useState<string[]>([]);
  /** The line being typed now. Its suggestions show under the box until the teacher moves on. */
  const [draft, setDraft] = useState<number | null>(null);
  const [opened, setOpened] = useState<Record<string, boolean>>({});
  /** Another class chosen by hand for a name, by its row key. */
  const [homes, setHomes] = useState<Record<string, string>>({});
  /** Grades the teacher changed by hand, by learner id or typed name. */
  const [grades, setGrades] = useState<Record<string, string>>({});
  const [logins, setLogins] = useState<Added[]>(carry.logins);
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const topRef = useRef<HTMLDivElement | null>(null);
  const boxRef = useRef<HTMLTextAreaElement | null>(null);
  const [doneSoFar, setDoneSoFar] = useState(0);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => { carry.text = text; carry.logins = logins; carry.busy = Boolean(busy); }, [carry, text, logins, busy]);
  // On a computer the cursor is ready in the box; on a phone that would throw up the keyboard.
  useEffect(() => { if (window.matchMedia('(min-width: 1024px)').matches) boxRef.current?.focus(); }, []);

  // Learners just added show as added at once; the fresh list follows quietly behind.
  const [joined, setJoined] = useState<ClassLearner[]>([]);
  const school = useMemo(() => everyone.filter((s) => !joined.some((j) => j.id === s.id)), [everyone, joined]);
  const roster = useMemo(() => [...inClass, ...joined.filter((j) => !inClass.some((r) => r.id === j.id))], [inClass, joined]);

  const rows = useMemo(
    () => planAdditions({ text, school, roster, answers, hints, mayTake }),
    [text, school, roster, answers, hints, mayTake],
  );
  const locked = (s: SchoolLearner) => Boolean(s.requires_transfer_request) && !mayTake;
  const joinGrade = (key: string, current: string | null | undefined, typed?: string | null) => grades[key] ?? (typed || gradeThatFits(current, band) || '');

  /** A new learner has no old grade to go by, so a class with several grades asks. */
  const newGrade = (row: AddRow) => grades[row.key] ?? row.grade ?? (band && band.low === band.high ? gradeThatFits(null, band) ?? '' : '');

  // ── Suggestions while a name is being typed ──────────────────────────────
  const draftLine = draft === null ? '' : (text.split('\n')[draft] ?? '').trim();
  const draftEntries = draftLine ? splitTypedNames(draftLine) : [];
  const draftTyped = draftEntries.length === 1 ? readTypedLine(draftEntries[0]) : null;
  const draftName = draftTyped?.name ?? '';
  const searching = draftName.length >= 2;
  const rosterIds = useMemo(() => new Set(roster.map((r) => r.id)), [roster]);
  const draftGrade = draftTyped?.grade ?? null;
  const suggestions = useMemo(
    // A class typed with the name says who is meant, so learners in that class come first.
    () => (searching ? suggestLearners<SchoolLearner>(draftName, [...school, ...roster.filter((r) => !school.some((s) => s.id === r.id))], draftGrade ? joiningRange({ name: draftGrade }) : band, rosterIds) : []),
    [searching, draftName, draftGrade, school, roster, band, rosterIds],
  );
  const draftRow = searching ? rows.find((r) => r.name.toLowerCase() === draftName.toLowerCase()) : undefined;

  // ── People worth suggesting before anything is typed ─────────────────────
  const groups = useMemo(() => {
    const byName = (list: SchoolLearner[]) => [...list].sort((a, b) => a.full_name.localeCompare(b.full_name));
    const classes = new Map<string, { id: string; label: string; people: SchoolLearner[] }>();
    for (const s of school) {
      if (!s.class_id) continue;
      const row = classes.get(s.class_id) ?? { id: s.class_id, label: s.current_class_name || 'Another class', people: [] };
      row.people.push(s);
      classes.set(s.class_id, row);
    }
    const rightGrade = (s: SchoolLearner) => Boolean(band && s.grade && bandCoversGrade(band, s.grade));
    const first = [
      { id: 'up', label: 'Coming up from the class below', people: byName(school.filter((s) => s.is_feeder_promotion)) },
      { id: 'fit', label: 'Right grade, not in a class yet', people: byName(school.filter((s) => !s.class_id && !s.is_feeder_promotion && rightGrade(s))) },
      { id: 'none', label: 'Not in any class', people: byName(school.filter((s) => !s.class_id && !s.is_feeder_promotion && !rightGrade(s))) },
    ].filter((g) => g.people.length > 0);
    const others = [...classes.values()]
      .map((g) => ({ ...g, people: byName(g.people) }))
      .sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
    return { first, others };
  }, [school, band]);
  type Group = (typeof groups.first)[number];
  const isOpen = (id: string) => opened[id] ?? id === groups.first[0]?.id;

  /** The grade a typed name will have: the one picked in the list, or the one written. */
  const gradeOf = (row: AddRow) => grades[row.person?.id ?? row.key] ?? row.grade;
  /** Has a grade this class does not have. Goes to the class that has it, unless the teacher keeps them here. */
  const otherClass = (row: AddRow) => {
    const grade = gradeOf(row);
    return Boolean(band && grade && !bandCoversGrade(band, grade) && homes[row.key] !== classId && (row.status === 'new' || (row.status === 'move' && row.person)));
  };

  const homeOf = (row: AddRow) => {
    const { sure, options } = homesFor(gradeOf(row)!, className, otherClasses);
    return { to: options.find((c) => c.id === homes[row.key]) ?? sure, options };
  };
  /** Already in the class their grade belongs to, so there is nothing to do. */
  const settled = (row: AddRow) => Boolean(row.person?.class_id && homeOf(row).to?.id === row.person.class_id);

  // ── Everything that one press of the button will do ──────────────────────
  const moving = new Map<string, string>();
  for (const id of ticked) {
    const s = school.find((x) => x.id === id);
    if (s && !locked(s)) moving.set(id, joinGrade(id, s.grade));
  }
  for (const row of rows) if (row.status === 'move' && row.person && !otherClass(row)) moving.set(row.person.id, joinGrade(row.person.id, row.person.grade, row.grade));
  const arms = Object.fromEntries(rows.filter((r) => r.status === 'move' && r.person && r.arm).map((r) => [r.person!.id, r.arm]));
  const creating = rows.filter((r) => r.status === 'new' && !otherClass(r));
  /** Names for the school's other classes, each going to its own. */
  const trips = new Map<string, { to: SchoolClass; rows: AddRow[] }>();
  const elsewhere: AddRow[] = [];
  for (const row of rows.filter(otherClass)) {
    if (settled(row)) continue;
    const { to } = homeOf(row);
    if (!to) { elsewhere.push(row); continue; }
    const trip = trips.get(to.id) ?? { to, rows: [] };
    trip.rows.push(row);
    trips.set(to.id, trip);
  }
  const away = [...trips.values()].reduce((n, t) => n + t.rows.length, 0);
  const asking = rows.filter((r) => r.status === 'ask').length;
  const here = moving.size + creating.length;
  const total = here + away;
  const tooMany = here > seatsLeft;
  const noGrade = creating.filter((r) => !newGrade(r)).length;
  const untold = creating.filter((r) => !r.grade);

  const answer = (key: string, value: string | null) => setAnswers((prev) => {
    const next = { ...prev };
    if (value) next[key] = value; else delete next[key];
    return next;
  });
  /** Change or remove one name in the list. The box is rewritten to match, each name with its own grade. */
  const rewrite = (row: AddRow, name: string | null) => {
    const line = name ? `${name}${row.grade ? ` - ${row.grade}${row.arm ?? ''}` : ''}${row.email ? `, ${row.email}` : ''}${row.sex ? `, ${row.sex}` : ''}` : null;
    if (line && grades[row.key]) setGrades((prev) => ({ ...prev, [line.toLowerCase()]: prev[row.key] }));
    setText(rows.flatMap((r) => (r.key === row.key ? (line ? [line] : []) : [r.line])).join('\n'));
  };
  const toggle = (id: string) => setTicked((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  /** Take one suggestion, clear what was typed, and leave the box ready for the next name. */
  const pick = (s: SchoolLearner) => {
    const typed = draftTyped?.grade;
    // Typed with a grade of another class: this is who was meant, and that class is where they go.
    if (typed && band && !bandCoversGrade(band, typed) && draftRow && !rosterIds.has(s.id)) {
      answer(draftRow.key, s.id);
      setText(`${text.split('\n').filter((l) => l.trim()).join('\n')}\n`);
      setDraft(null);
      boxRef.current?.focus({ preventScroll: true });
      return;
    }
    if (!rosterIds.has(s.id)) {
      setTicked((prev) => new Set(prev).add(s.id));
      setPicked((prev) => [s.id, ...prev.filter((id) => id !== s.id)]);
      if (typed) setGrades((prev) => ({ ...prev, [s.id]: typed }));
    }
    setText(text.split('\n').filter((_, i) => i !== draft).join('\n'));
    setDraft(null);
    boxRef.current?.focus({ preventScroll: true });
  };
  const pickNew = () => {
    if (draftRow && draftRow.options.length) answer(draftRow.key, NEW_LEARNER);
    setText(`${text.split('\n').filter((l) => l.trim()).join('\n')}\n`);
    setDraft(null);
    boxRef.current?.focus({ preventScroll: true });
  };
  /** A learner already in this class: the new grade is saved at once. */
  const [saved, setSaved] = useState<Record<string, string>>({});
  const saveGrade = async (s: ClassLearner, grade: string) => {
    const before = saved[s.id];
    setSaved((prev) => ({ ...prev, [s.id]: grade }));
    try {
      await send(`/api/classes/${classId}/enroll`, 'PATCH', { updateStudent: { studentId: s.id, grade } });
      carry.changed = true;
      toast.success(`${s.full_name} is now in ${grade}.`);
    } catch (e: any) {
      setSaved((prev) => ({ ...prev, [s.id]: before ?? s.grade ?? '' }));
      toast.error(e?.message || 'The grade was not saved. Please try again.');
    }
  };

  /** The lists as they came, because reading one keeps only names and classes. */
  const listsRead = useRef<string[]>([]);
  const readList = async (source: string) => {
    if (source.trim().length < 2) return;
    listsRead.current.push(source);
    setBusy('reading');
    try {
      const json = await send(`/api/classes/${classId}/enroll/ai-parse`, 'POST', {
        rawText: source,
        className,
        defaultGrade: '',
        availableStudents: school.map((s) => ({ id: s.id, full_name: s.full_name, grade: s.grade || null, current_class_name: s.current_class_name || null })),
      });
      const found: Array<{ extractedName: string; grade: string | null; sex?: string | null; matchedStudentId: string | null }> = Array.isArray(json.students) ? json.students : [];
      if (!found.length) { toast.error('No names were found in that list.'); return; }
      const lines = found.map((f) => `${f.extractedName}${f.grade ? ` - ${f.grade}` : ''}${f.sex ? `, ${f.sex}` : ''}`);
      // Where our own name rule is sure, it wins; the reader's match is only offered as a question.
      const plain = planAdditions({ text: lines.join('\n'), school, roster, mayTake });
      const unsure = new Set(plain.filter((r) => r.status === 'new' || r.status === 'ask').map((r) => r.key));
      setHints(Object.fromEntries(found.flatMap((f, i) => {
        const key = lines[i].toLowerCase();
        return f.matchedStudentId && unsure.has(key) ? [[key, [f.matchedStudentId]]] : [];
      })));
      setAnswers({});
      setText(lines.join('\n'));
      toast.success(`${count(found.length)} found. Check them below.`);
    } catch (e: any) {
      toast.error(e?.message || 'The list could not be read. You can still type the names.');
    } finally {
      setBusy(null);
    }
  };

  const readFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy('reading');
    try {
      const { text: content } = await extractDocumentText(file, 18_000);
      if (!content.trim()) { toast.error(`No writing could be read in ${file.name}.`); return; }
      setText(content);
      await readList(content);
    } catch (err: any) {
      toast.error(err?.message || `${file.name} could not be read.`);
    } finally {
      setBusy(null);
    }
  };

  const askTeacher = async (people: ClassLearner[]) => {
    setBusy(people.length === 1 ? people[0].id : 'asking');
    const failed: string[] = [];
    for (const person of people) {
      try {
        await send('/api/student-transfer-requests', 'POST', {
          student_id: person.id,
          to_class_id: classId,
          reason: `Please move ${person.full_name} to ${className}.`,
        });
      } catch (e: any) {
        failed.push(`${person.full_name}: ${e?.message}`);
      }
    }
    const sent = people.length - failed.length;
    if (sent) toast.success(`Request sent for ${count(sent)}.`);
    if (failed.length) toast.error(failed.slice(0, 3).join(' '));
    await onChanged();
    setBusy(null);
  };

  const addAll = async () => {
    if (!total || tooMany || noGrade) return;
    setBusy('adding');
    setDoneSoFar(0);
    const nameOf = new Map(school.map((s) => [s.id, s]));
    const done: Result = { added: [], problems: [], before: [], where: [] };
    const keep = new Set([...rows.filter((r) => r.status === 'ask' || r.status === 'locked'), ...elsewhere].map((r) => r.key));
    const nextHints: Record<string, string[]> = { ...hints };

    type Stop = { id: string; name: string; moving: Map<string, string>; arms: Record<string, string | null>; creating: AddRow[] };
    const stops: Stop[] = [{ id: classId, name: className, moving, arms, creating }];
    for (const { to, rows: going } of trips.values()) {
      const movers = going.filter((r) => r.person);
      stops.push({
        id: to.id,
        name: to.name,
        moving: new Map(movers.map((r) => [r.person!.id, gradeOf(r)!])),
        arms: Object.fromEntries(movers.filter((r) => r.arm).map((r) => [r.person!.id, r.arm])),
        creating: going.filter((r) => !r.person),
      });
    }
    const addTo = async ({ id: to, name: toName, moving, arms, creating }: Stop) => {
    const already = done.added.length;
    if (moving.size) {
      try {
        const json = await send(`/api/classes/${to}/enroll`, 'PUT', {
          studentIds: [...moving.keys()],
          gradeAction: 'fit',
          studentArms: arms,
          studentSexes: Object.fromEntries(rows.filter((r) => r.sex && r.person && moving.has(r.person.id)).map((r) => [r.person!.id, r.sex])),
studentActions: Object.fromEntries([...moving].map(([id, g]) => [id, g || 'fit'])),
        });
        const joined = new Set<string>(Array.isArray(json.enrolledIds) ? json.enrolledIds : []);
        const reasons = new Map<string, string>((json.notAdded ?? []).map((n: { id: string; error: string }) => [n.id, n.error]));
        for (const [id, g] of moving) {
          const s = nameOf.get(id);
          if (!s) continue;
          if (joined.has(id)) {
            done.added.push({ id, name: s.full_name, grade: g || null, isNew: false, email: s.email || undefined });
            done.before.push({ id, name: s.full_name, to, classId: s.class_id ?? null, grade: s.grade ?? null, ...(json.previousArms && id in json.previousArms ? { arm: json.previousArms[id] } : {}) });
          } else {
            done.problems.push(`${s.full_name}: ${reasons.get(id) || 'belongs to another school or teacher, so was not moved.'}`);
          }
        }
      } catch (e: any) {
        done.problems.push(`The ${count(moving.size)} already in the school: ${e?.message}`);
        rows.filter((r) => r.status === 'move' && r.person && moving.has(r.person.id)).forEach((r) => keep.add(r.key));
      }
    }

    for (let at = 0; at < creating.length; at += 6) {
      const group = creating.slice(at, at + 6);
      setDoneSoFar(done.added.length);
      try {
        const json = await send(`/api/classes/${to}/enroll`, 'PATCH', {
          quickAddNames: group.map((r) => (grades[r.key] ? `${r.name} - ${grades[r.key]}${r.arm ?? ''}${r.email ? `, ${r.email}` : ''}${r.sex ? `, ${r.sex}` : ''}` : r.line)),
          forceCreateNames: group.filter((r) => answers[r.key] === NEW_LEARNER).map((r) => r.name),
        });
        for (const a of json.quickAdded ?? []) {
          const isNew = a.mode === 'created';
          const s = nameOf.get(a.studentId);
          done.added.push({ id: a.studentId, name: a.fullName, grade: a.grade, isNew, email: a.email, password: a.password });
          done.before.push({ id: a.studentId, name: a.fullName, to, classId: s?.class_id ?? null, grade: s?.grade ?? null });
        }
        const rowFor = (input: string) => group.find((r) => r.name.toLowerCase() === input.toLowerCase())
          ?? group.find((r) => r.line.toLowerCase().includes(input.toLowerCase()));
        for (const q of json.quickAmbiguous ?? []) {
          const row = rowFor(q.input);
          if (row) { keep.add(row.key); nextHints[row.key] = q.candidates.map((c: { id: string }) => c.id); }
          done.problems.push(`${q.input}: the school has someone with a similar name. Choose who it is in the list.`);
        }
        for (const q of json.quickErrors ?? []) {
          const row = rowFor(q.input);
          if (row) keep.add(row.key);
          done.problems.push(`${q.input}: ${q.error}`);
        }
      } catch (e: any) {
        done.problems.push(`New accounts: ${e?.message}`);
        group.forEach((r) => keep.add(r.key));
      }
    }
    if (done.added.length > already) done.where.push({ name: toName, count: done.added.length - already });
    };
    // One class after another, so a full class or a lost line stops only its own names.
    for (const stop of stops) await addTo(stop);

    // A parent number written beside a name is kept with the learner. A number we already hold is left alone.
    const phoneOf = phonesInList([...listsRead.current, text].join('\n'));
    const numbers = done.added.flatMap((a) => {
      const row = rows.find((r) => r.person?.id === a.id);
      const phone = phoneOf(row?.name ?? a.name);
      const to = done.before.find((b) => b.id === a.id)?.to;
      return phone && to ? [{ name: a.name, to, body: { student_id: a.id, parent_phone: phone, only_if_empty: true } }] : [];
    });
    const lost = (await Promise.all(numbers.map((n) => send(`/api/classes/${n.to}/intake`, 'PATCH', n.body).then(() => null, () => n.name)))).filter(Boolean);
    if (lost.length) done.problems.push(`The parent number was not saved for ${lost.join(', ')}. Add it under Parents.`);

    // Names still needing an answer stay in the box; the rest are finished with.
    setText(rows.filter((r) => keep.has(r.key)).map((r) => r.line).join('\n'));
    setHints(nextHints);
    setTicked(new Set());
    setPicked([]);
    setDraft(null);
    setGrades({});
    setHomes({});
    setResult(done);
    setLogins((prev) => [...prev, ...done.added.filter((a) => a.isNew && a.password)]);
    if (done.added.length) {
      carry.changed = true;
      const came = new Set(done.before.filter((b) => b.to === classId).map((b) => b.id));
      setJoined((prev) => [...prev, ...done.added.filter((a) => came.has(a.id)).map((a) => ({ id: a.id, full_name: a.name, grade: a.grade, class_id: classId }))]);
    }
    setBusy(null);
    topRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    if (window.matchMedia('(min-width: 1024px)').matches) boxRef.current?.focus({ preventScroll: true });
    void onChanged();
  };

  const undo = async () => {
    if (!result?.before.length) return;
    setBusy('undo');
    const failed: string[] = [];
    for (const b of result.before) {
      try {
        if (b.classId && b.classId !== b.to) {
          await send(`/api/classes/${b.classId}/enroll`, 'POST', { studentId: b.id, gradeAction: 'retain', targetGrade: b.grade || undefined });
        } else {
          await send(`/api/classes/${b.to}/enroll`, 'DELETE', { studentId: b.id });
          if (b.grade) await send(`/api/classes/${b.to}/enroll`, 'PATCH', { updateStudent: { studentId: b.id, grade: b.grade } });
        }
      if (b.arm !== undefined) {
          await send(`/api/classes/${b.classId || b.to}/enroll`, 'PATCH', { updateStudent: { studentId: b.id, class_arm: b.arm } });
        }
      } catch (e: any) {
        failed.push(`${b.name}: ${e?.message}`);
      }
    }
    const gone = new Set(result.before.map((b) => b.id));
    setJoined((prev) => prev.filter((j) => !gone.has(j.id)));
if (!failed.length) setLogins((prev) => prev.filter((a) => !gone.has(a.id)));
    setResult(failed.length ? { added: [], before: [], where: [], problems: failed.map((f) => `Not undone. ${f}`) } : null);
    if (!failed.length) toast.success('Undone. Everyone is back where they were.');
    setBusy(null);
    void onChanged();
  };

  const printCards = () => printClassCards({ id: classId, className }, logins.map((one) => ({ id: one.id, full_name: one.name, grade: one.grade, email: one.email, temp_password: one.password })))
    .catch((error) => { toast.error(error instanceof TypeError ? 'No internet. Please try again.' : error?.message || 'The cards could not be prepared. Please try again.'); });
  const copyLogins = async (list: Added[]) => {
    try {
      await navigator.clipboard.writeText(list.map((a) => `${a.name}: ${a.email ?? ''} / ${a.password}`).join('\n'));
      toast.success('Logins copied');
    } catch {
      toast.error('Could not copy. Select the logins and copy them by hand.');
    }
  };

  const from = (s: ClassLearner) => [
    canonicalGrade(s.grade) || s.grade,
    s.sister_school_name || (s.class_id ? s.current_class_name || 'another class' : 'not in a class'),
  ].filter(Boolean).join(', ');

  const askButton = (person: ClassLearner) => person.pending_transfer_request_id ? (
    <span className="text-xs font-semibold text-muted-foreground">Asked. Waiting.</span>
  ) : (
    <button type="button" disabled={!!busy} onClick={() => void askTeacher([person])} className={link}>
      {busy === person.id ? 'Sending…' : 'Ask them'}
    </button>
  );

  /** This class's grades come first: from its name, or from who is in it when the class mixes levels. */
  const taken = new Set(roster.map((r) => saved[r.id] ?? canonicalGrade(r.grade)));
  const choices: readonly string[] = SINGLE_GRADES.filter((g) => (band ? bandCoversGrade(band, g) : taken.has(g)));
  const gradePick = (key: string, name: string, value: string, change = (g: string) => setGrades((prev) => ({ ...prev, [key]: g }))) => (
    <GradeSelect name={name} value={value} first={choices} disabled={!!busy} onChange={change} />
  );
  const hereGrade = (s: ClassLearner) => gradePick(s.id, s.full_name, saved[s.id] ?? canonicalGrade(s.grade) ?? s.grade ?? '', (g) => void saveGrade(s, g));

const person = (s: SchoolLearner) => (
    <li key={s.id} className="flex min-h-14 items-center gap-3 px-4 py-2">
      {locked(s) ? (
        <>
          <Words name={s.full_name} note={`${from(s)}. With ${s.current_teacher_name || 'another teacher'}`} />
          {askButton(s)}
        </>
      ) : (
        <>
          <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
            <input type="checkbox" checked={ticked.has(s.id)} onChange={() => toggle(s.id)} className="h-5 w-5 shrink-0 accent-primary" />
            <Words name={s.full_name} note={from(s)} />
          </label>
          {gradePick(s.id, s.full_name, joinGrade(s.id, s.grade), (g) => { setGrades((prev) => ({ ...prev, [s.id]: g })); setTicked((prev) => new Set(prev).add(s.id)); })}
        </>
      )}
    </li>
  );

  const groupBlock = (g: Group) => {
    const canTick = g.people.filter((s) => !locked(s));
    const canAsk = g.people.filter((s) => locked(s) && !s.pending_transfer_request_id);
    const allTicked = canTick.length > 0 && canTick.every((s) => ticked.has(s.id));
    return (
      <section key={g.id} className="border-t border-border lg:first:border-t-0">
        <div className="flex items-center gap-3 px-4">
          <button type="button" aria-expanded={isOpen(g.id)} onClick={() => setOpened((prev) => ({ ...prev, [g.id]: !isOpen(g.id) }))} className={heading}>
            <ChevronDownIcon className={`h-4 w-4 shrink-0 transition-transform ${isOpen(g.id) ? '' : '-rotate-90'}`} />
            <span className="min-w-0 break-words">{g.label} ({g.people.length})</span>
          </button>
          {isOpen(g.id) && canTick.length > 1 && (
            <button
              type="button"
              className={link}
              onClick={() => setTicked((prev) => {
                const next = new Set(prev);
                canTick.forEach((s) => (allTicked ? next.delete(s.id) : next.add(s.id)));
                return next;
              })}
            >
              {allTicked ? 'Untick all' : 'Tick all'}
            </button>
          )}
          {isOpen(g.id) && canTick.length === 0 && canAsk.length > 1 && (
            <button type="button" disabled={!!busy} onClick={() => void askTeacher(canAsk)} className={link}>
              {busy === 'asking' ? 'Sending…' : `Ask for all ${canAsk.length}`}
            </button>
          )}
        </div>
        {isOpen(g.id) && <ul className="divide-y divide-border/60 border-t border-border/60">{g.people.map(person)}</ul>}
      </section>
    );
  };

  const typedRow = (row: (typeof rows)[number]) => {
    const canChange = row.status !== 'ask' && (answers[row.key] || (row.status === 'move' && row.canBeNew));
    const who = row.person;
    const other = otherClass(row);
    const home = other ? homeOf(row) : null;
    const what = who ? from(who) : 'New learner. A login will be made';
    const note = row.status === 'here' ? 'Already in this class'
      : home ? (settled(row) ? `Already in ${home.to!.name}` : home.to ? `${what}. Goes to ${home.to.name}` : home.options.length ? `Which ${gradeOf(row)} class?` : `No class of yours here takes ${gradeOf(row)}`)
        : row.status === 'new' ? 'New learner. A login will be made'
        : row.status === 'locked' && who ? `${from(who)}. With ${who.current_teacher_name || 'another teacher'}`
          : row.status === 'move' && who ? from(who) : 'Which one is it?';
    // The same name with a class far from the old one may be another child.
    const jump = who && row.status === 'move' ? gradeStep(who.grade, gradeOf(row)) : null;
    const odd = jump !== null && (jump > 2 || jump < -1);
    const details = [note, row.arm && (row.status === 'move' || row.status === 'new') && `Arm ${row.arm}`, row.sex && row.status !== 'here' && (row.sex === 'male' ? 'Boy' : 'Girl'), odd && 'The class is very different. Check it is the same child'].filter(Boolean).join('. ');
    return (
      <li key={row.key} className="px-4 py-2">
        <div className="flex min-h-10 items-center gap-3">
          <Words name={who?.full_name ?? row.name} onRename={who ? undefined : (name) => rewrite(row, name)} note={details} strong={row.status === 'ask' || odd || (other && !home?.to)}>
            {other && !settled(row) && <button type="button" disabled={!!busy} onClick={() => setHomes((prev) => ({ ...prev, [row.key]: classId }))} className="mr-4 min-h-8 text-xs font-bold text-primary hover:underline">Keep in this class</button>}
            {homes[row.key] === classId && <button type="button" disabled={!!busy} onClick={() => setHomes(({ [row.key]: _, ...rest }) => rest)} className="mr-4 min-h-8 text-xs font-bold text-primary hover:underline">Put in their own class</button>}
            {canChange && (
              <button type="button" onClick={() => answer(row.key, answers[row.key] ? null : NEW_LEARNER)} className="min-h-8 text-xs font-bold text-primary hover:underline">
                {answers[row.key] ? 'Change' : 'Someone else?'}
              </button>
            )}
          </Words>
          {row.status === 'here' && who && hereGrade(who)}
          {row.status === 'move' && who && gradePick(who.id, who.full_name, joinGrade(who.id, who.grade, row.grade))}
          {row.status === 'new' && gradePick(row.key, row.name, newGrade(row))}
          {row.status === 'locked' && who && askButton(who)}
          <button type="button" disabled={!!busy} aria-label={`Remove ${row.name} from this list`} onClick={() => rewrite(row, null)} className="-mr-2 inline-flex h-10 w-10 shrink-0 items-center justify-center text-muted-foreground hover:text-foreground">
            <XMarkIcon className="h-4 w-4" />
          </button>
        </div>
        {home && home.options.length > 1 && !settled(row) && (
          <select aria-label={`Class for ${who?.full_name ?? row.name}`} value={home.to?.id ?? ''} disabled={!!busy} onChange={(e) => setHomes((prev) => ({ ...prev, [row.key]: e.target.value }))} className="mt-1 min-h-11 w-full rounded-lg border border-border bg-background px-2 text-sm text-foreground">
            {!home.to && <option value="" disabled>Choose a class</option>}
            {home.options.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        )}
        {row.status === 'ask' && (
          <div className="mt-1 divide-y divide-border/60 rounded-lg border border-border">
            {row.options.map((o) => (
              <button key={o.id} type="button" onClick={() => answer(row.key, o.id)} className={choice}>
                <strong>{o.full_name}</strong> <span className="text-muted-foreground">{from(o)}</span>
              </button>
            ))}
            {row.canBeNew ? (
              <button type="button" onClick={() => answer(row.key, NEW_LEARNER)} className={choice}>None of these. This is a new learner</button>
            ) : (
              <p className="px-3 py-2 text-xs text-muted-foreground">If this is a different child, add their middle name above.</p>
            )}
          </div>
        )}
      </li>
    );
  };

  const shownRows = rows.filter((r) => r !== draftRow);
  const typing = rows.length > 0;
  /** People already chosen stay in view: all of them beside typed names, otherwise those taken from the search. */
  const chosen = [...new Set([...picked, ...(typing ? ticked : [])])].flatMap((id) => school.find((s) => s.id === id && ticked.has(id) && !shownRows.some((r) => r.person?.id === id)) ?? []);
  const tickedCount = [...ticked].filter((id) => moving.has(id)).length;
  /** Beside the Add button, so it is in reach however long the list is. */
  const sameGrade = tickedCount > 1 && (
    <div className="flex shrink-0 items-center justify-between gap-3 text-sm font-semibold text-foreground">
      Grade for the {tickedCount} ticked
      {gradePick('all-ticked', 'everyone ticked', new Set([...ticked].map((id) => moving.get(id)).filter(Boolean)).size === 1 ? moving.get([...ticked].find((id) => moving.has(id))!) ?? '' : '',
        (g) => setGrades((prev) => ({ ...prev, ...Object.fromEntries([...ticked].map((id) => [id, g])) })))}
    </div>
  );
  const suggestionList = searching && !loading && (
    <section aria-label="Suggestions" className="border-t border-border bg-primary/5 lg:first:border-t-0">
      <ul className="divide-y divide-border/60">
        {suggestions.map((s) => (
          <li key={s.id} className="flex min-h-14 items-center gap-3 px-4">
            {rosterIds.has(s.id) ? <><Words name={s.full_name} note="Already in this class" />{hereGrade(s)}</>
              : locked(s) ? <><Words name={s.full_name} note={`${from(s)}. With ${s.current_teacher_name || 'another teacher'}`} />{askButton(s)}</>
                : (
                  // Keeping the cursor in the box keeps the phone keyboard up for the next name.
                  <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => pick(s)} className="flex min-h-14 min-w-0 flex-1 items-center gap-3 py-1 text-left">
                    <Words name={s.full_name} note={s.is_feeder_promotion ? `${from(s)}. Coming up` : from(s)} />
                    <span className="shrink-0 text-sm font-bold text-primary">{ticked.has(s.id) ? 'Chosen' : 'Choose'}</span>
                  </button>
                )}
          </li>
        ))}
        {draftRow && draftRow.canBeNew && draftName.length >= 3 && (
          <li>
            <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={pickNew} className="min-h-12 w-full px-4 py-2 text-left text-sm font-bold text-primary">
              {suggestions.length ? 'None of these. ' : 'Nobody here has this name. '}Add “{draftName}” as a new learner
            </button>
          </li>
        )}
      </ul>
    </section>
  );
  const othersCount = groups.others.length;
  const help = searching ? '' : tooMany ? `This class has only ${seatsLeft} place${seatsLeft === 1 ? '' : 's'} left.`
    : noGrade ? (noGrade === 1 ? 'Choose a grade for the new learner.' : `Choose a grade for the ${noGrade} new learners.`)
      : asking ? (asking === 1 ? 'One name still needs your answer.' : `${asking} names still need your answer.`)
        : elsewhere.length ? `${elsewhere.length === 1 ? 'One name has' : `${elsewhere.length} names have`} no class yet.${total ? ' The rest can be added now.' : ''}`
          : '';
  /** What the button will do, in words, when the names go to more than one class. */
  const plan = !help && away ? [...(here ? [`${here} to this class`] : []), ...[...trips.values()].map((t) => `${t.rows.length} to ${t.to.name}`)].join(', ') : '';

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1 flex-col lg:grid lg:grid-cols-[minmax(20rem,2fr)_3fr] lg:overflow-hidden">
      <div ref={topRef} className="flex max-h-[55%] shrink-0 flex-col overflow-y-auto lg:max-h-none lg:min-h-0 lg:border-r lg:border-border">
      {result && !keyboardOpen && (
        <div role="status" className="border-b border-border px-4 py-3 text-sm">
          <div className="flex items-center justify-between gap-3">
            <p className="font-bold text-foreground">{result.added.length ? `${count(result.added.length)} added` : result.problems.length ? 'Please check these' : ''}</p>
            {result.before.length > 0 && (
              <button type="button" disabled={!!busy} onClick={() => void undo()} className={link}>{busy === 'undo' ? 'Undoing…' : 'Undo'}</button>
            )}
          </div>
          {result.where.length > 1 && <p className="mt-1 text-muted-foreground">{result.where.map((w) => `${w.count} in ${w.name}`).join(', ')}</p>}
          {result.problems.map((p) => <p key={p} className="mt-1 text-amber-800 dark:text-amber-300">{p}</p>)}
        </div>
      )}
      {logins.length > 0 && !keyboardOpen && (
        <div className="max-h-36 shrink-0 overflow-y-auto border-b border-border px-4 py-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-x-4">
            <p className="font-bold text-foreground">New logins</p>
            <span className="flex gap-4">
              <button type="button" onClick={() => void copyLogins(logins)} className={link}>Copy</button>
              <button type="button" onClick={() => void printCards()} className={link}>Print cards</button>
            </span>
          </div>
          {logins.map((a) => <p key={a.id} className="break-all text-xs text-muted-foreground"><strong className="text-foreground">{a.name}</strong> {a.email} / {a.password}</p>)}
        </div>
      )}

      <div className={`flex shrink-0 flex-col px-4 lg:min-h-64 lg:flex-1 lg:pt-4 lg:pb-2 ${keyboardOpen ? 'py-2' : 'pt-3 pb-1'}`}>
        <label htmlFor="learner-names" className="sr-only">Names to add, one on each line</label>
        <textarea
          ref={boxRef}
          id="learner-names"
          rows={Math.min(3, Math.max(keyboardOpen ? 1 : text ? 2 : 3, text.split('\n').length))}
          value={text}
          onChange={(e) => {
            const { value, selectionStart } = e.target;
            const how = (e.nativeEvent as InputEvent).inputType ?? '';
            const pasted = /paste|drop/i.test(how);
            setText(value);
            // A table or a paragraph is read at once. The words stay in the box if that fails.
            if (pasted && looksUntidy(value) && !busy && !loading) void readList(value);
            setDraft(pasted ? null : value.slice(0, selectionStart).split('\n').length - 1);
          }}
          onBlur={() => setDraft(null)}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="words"
          spellCheck={false}
          placeholder={'Name and class, one on each line:\nAda Obi JSS 2\nSam Agha Basic 4, 0803 123 4567'}
          className="block w-full resize-none lg:min-h-0 lg:flex-1 rounded-xl border border-border bg-background p-3 text-base text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
        />
        <div className={`flex items-center justify-between gap-4 ${keyboardOpen && !looksUntidy(text) ? 'hidden' : ''}`}>
          <input ref={fileRef} type="file" accept=".pdf,.docx,.doc,.xlsx,.xls,.pptx,.ppt,.csv,.txt,image/*" onChange={(e) => void readFile(e)} className="hidden" aria-label="Upload a class list" />
          {busy === 'reading' ? <span role="status" className={link}>Reading the list…</span>
            : looksUntidy(text) ? <button type="button" disabled={!!busy} onClick={() => void readList(text)} className={link}>Pick out the names for me</button>
              : <button type="button" disabled={!!busy} onClick={() => fileRef.current?.click()} className={link}>Or upload a list or a photo of it</button>}
          {text.trim() && <button type="button" disabled={!!busy} onClick={() => { setText(''); setAnswers({}); setHints({}); }} className={link}>Clear</button>}
        </div>
      </div>
      </div>

      <div className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain">
      {suggestionList}
      {loading ? (
        <p role="status" className="border-t border-border px-4 py-6 text-sm text-muted-foreground lg:border-t-0">Getting this school’s learners…</p>
      ) : typing || searching ? (
        <ul className="divide-y divide-border border-t border-border lg:border-t-0" aria-label="Names to add">
          {untold.length > 1 && (
            <li className="flex min-h-14 items-center justify-between gap-3 px-4 py-2 text-sm font-semibold text-foreground">
              Same grade for all {untold.length} new learners?
              {gradePick('all-new', 'all new learners', untold.every((r) => newGrade(r) === newGrade(untold[0])) ? newGrade(untold[0]) : '', (g) => setGrades((prev) => ({ ...prev, ...Object.fromEntries(untold.map((r) => [r.key, g])) })))}
            </li>
          )}
          {chosen.map(person)}
          {shownRows.map(typedRow)}
        </ul>
      ) : (
        <>
          {chosen.length > 0 && <ul className="divide-y divide-border border-t border-border lg:border-t-0" aria-label="Chosen">{chosen.map(person)}</ul>}
          {groups.first.map(groupBlock)}
          {othersCount > 0 && (
            <section className="border-t border-border lg:first:border-t-0">
              <div className="px-4">
                <button type="button" aria-expanded={isOpen('others')} onClick={() => setOpened((prev) => ({ ...prev, others: !isOpen('others') }))} className={heading}>
                  <ChevronDownIcon className={`h-4 w-4 shrink-0 transition-transform ${isOpen('others') ? '' : '-rotate-90'}`} />
                  From another class
                </button>
              </div>
              {isOpen('others') && groups.others.map(groupBlock)}
            </section>
          )}
          {roster.length > 0 && (
            <section className="border-t border-border lg:first:border-t-0">
              <div className="px-4">
                <button type="button" aria-expanded={isOpen('here')} onClick={() => setOpened((prev) => ({ ...prev, here: !isOpen('here') }))} className={heading}>
                  <ChevronDownIcon className={`h-4 w-4 shrink-0 transition-transform ${isOpen('here') ? '' : '-rotate-90'}`} />
                  Already in this class: change a grade ({roster.length})
                </button>
              </div>
              {isOpen('here') && (
                <ul className="divide-y divide-border/60 border-t border-border/60">
                  {[...roster].sort((a, b) => a.full_name.localeCompare(b.full_name)).map((s) => (
                    <li key={s.id} className="flex min-h-14 items-center gap-3 px-4 py-2"><Words name={s.full_name} note="" />{hereGrade(s)}</li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </>
      )}
      </div>

      </div>

      <div className={`${keyboardOpen && !total ? 'hidden' : 'flex'} shrink-0 flex-col gap-2 border-t border-border px-4 ${keyboardOpen ? 'py-2' : 'py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]'} sm:flex-row sm:items-center sm:justify-between sm:gap-4`}>
        {!loading && !searching && sameGrade}
        <div aria-live="polite" className="min-w-0 empty:hidden sm:flex-1 text-sm font-semibold text-amber-800 dark:text-amber-300">
          {!loading && help && <p>{help}</p>}
          {!loading && !searching && plan && <p className="text-foreground">{plan}</p>}
        </div>
        <div className="flex shrink-0 gap-2 sm:justify-end">
          <button type="button" disabled={busy === 'adding' || busy === 'undo'} onClick={onClose} className="min-h-11 flex-1 rounded-xl border border-border px-5 group-data-[keyboard=open]/window:hidden text-sm font-bold text-foreground hover:bg-muted disabled:opacity-50 sm:flex-none">
            {result?.added.length ? 'Done' : 'Close'}
          </button>
          {total > 0 && !loading && (
            <button
              type="button"
              disabled={!!busy || tooMany || noGrade > 0}
              onClick={() => void addAll()}
              className="flex min-h-11 flex-[2] items-center justify-center gap-2 rounded-xl bg-primary px-6 text-sm font-black text-primary-foreground hover:opacity-90 disabled:opacity-40 sm:min-w-48 sm:flex-none"
            >
              {busy === 'adding' ? <ArrowPathIcon className="h-4 w-4 animate-spin" /> : <CheckCircleIcon className="h-4 w-4" />}
              {busy === 'adding' ? (doneSoFar ? `Added ${doneSoFar} of ${total}` : 'Adding…') : `Add ${count(total)}`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function Words({ name, note, strong, onRename, children }: { name: string; note: string; strong?: boolean; onRename?: (name: string) => void; children?: React.ReactNode }) {
  return (
    <span className="min-w-0 flex-1">
      {onRename ? <NameBox key={name} name={name} onRename={onRename} /> : <span className="block break-words text-sm font-bold text-foreground">{name}</span>}
      <span className={`block text-xs ${strong ? 'font-bold text-amber-800 dark:text-amber-300' : 'text-muted-foreground'}`}>{note}</span>
      {children}
    </span>
  );
}

/** A name that can be corrected where it stands. It changes when the teacher leaves it or presses Enter. */
function NameBox({ name, onRename }: { name: string; onRename: (name: string) => void }) {
  const [value, setValue] = useState(name);
  const save = () => {
    const next = value.replace(/[\n;,]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (next.length < 2) setValue(name);
    else if (next !== name) onRename(next);
  };
  return (
    <input
      aria-label={`Correct the name ${name}`}
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
      className="block min-h-0! w-full min-w-0 rounded-none! border-0! border-b! border-dashed! border-border bg-transparent p-0! text-sm! font-bold text-foreground focus:border-primary focus:outline-none"
    />
  );
}

const link = 'inline-flex min-h-10 shrink-0 items-center text-sm font-bold text-primary hover:underline disabled:opacity-50';
const heading = 'flex min-h-12 min-w-0 flex-1 items-center gap-2 text-left text-sm font-bold text-foreground';
const choice = 'block min-h-11 w-full px-3 py-2 text-left text-sm text-foreground hover:bg-muted';
