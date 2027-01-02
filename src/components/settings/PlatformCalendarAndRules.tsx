"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { ArrowPathIcon, CheckIcon } from "@/lib/icons";
import {
  academicYearOptions,
  liveAcademicSession,
  nextAcademicSession,
  rememberTermStarts,
} from "@/lib/reports/academic-period";
import { PLATFORM_RULES, ruleProblem, RULE_SECTIONS, type Rule, type RuleSection } from "@/lib/config/platform-rules";
import { SessionCorrection, type AcademicTermRow } from "./SessionCorrection";

const INPUT = "min-h-11 w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none disabled:opacity-60";
const SAVE = "inline-flex min-h-11 items-center gap-2 rounded-xl bg-primary px-5 py-2 text-sm font-bold text-primary-foreground disabled:opacity-50";
const TERMS = [1, 2, 3] as const;
const TERM_NAMES = { 1: "First Term", 2: "Second Term", 3: "Third Term" } as const;

type Dates = Record<string, { start: string; end: string }>;
const noDates = (): Dates => ({ term1: { start: "", end: "" }, term2: { start: "", end: "" }, term3: { start: "", end: "" } });

const longDate = (iso: string) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

function Saving({ busy, label }: { busy: boolean; label: string }) {
  return (
    <>
      {busy ? <ArrowPathIcon className="h-4 w-4 animate-spin" /> : <CheckIcon className="h-4 w-4" />}
      {busy ? "Saving…" : label}
    </>
  );
}

/** The term in force, the dates that move it, and the rules the platform obeys. */
export function PlatformCalendarAndRules({ schoolId, isAdmin }: { schoolId: string | null; isAdmin: boolean }) {
  const [year, setYear] = useState("");
  const [terms, setTerms] = useState<AcademicTermRow[]>([]);
  const [dates, setDates] = useState<Dates>(noDates);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const res = await fetch(`/api/settings/academic-year${schoolId ? `?school_id=${schoolId}` : ""}`, { cache: "no-store" });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error);
      const rows = (j.terms ?? []) as AcademicTermRow[];
      rememberTermStarts(rows);
      setTerms(rows);
      setYear(j.effective ?? j.platform ?? "");
      setDates({ ...noDates(), ...(j.term_calendar ?? {}) });
    } catch {
      setFailed(true);
    }
  }, [schoolId]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- first load of the saved dates
  useEffect(() => { void load(); }, [load]);

  const showYear = (next: string) => {
    setYear(next);
    setDates(Object.fromEntries(TERMS.map((n) => {
      const row = terms.find((t) => t.academic_year === next && t.term_number === n);
      return [`term${n}`, { start: row?.start_date ?? "", end: row?.end_date ?? "" }];
    })));
  };

  const save = async () => {
    const starts = TERMS.map((n) => dates[`term${n}`].start).filter(Boolean);
    if (starts.some((day, i) => i > 0 && day <= starts[i - 1])) {
      toast.error("Each term must start after the one before it.");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/settings/academic-year", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ year, term_calendar: dates, ...(schoolId ? { school_id: schoolId } : {}) }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error);
      const kept = year;
      await load();
      setYear(kept);
      setDates(dates);
      toast.success("Term dates saved");
    } catch (cause) {
      toast.error((cause instanceof Error && cause.message) || "The dates were not saved. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const live = liveAcademicSession();
  const next = nextAcademicSession(live);
  const nextStart = terms.find((t) => t.academic_year === next.periodLabel && t.term_label === next.termLabel)?.start_date;
  const years = [...new Set([...terms.map((t) => t.academic_year), ...academicYearOptions()])].sort().reverse();

  return (
    <div className="divide-y divide-border">
      {/* The term follows the dates below, so nobody has to switch it. */}
      <div className="bg-primary/5 p-4">
        <p className="text-lg font-black text-foreground">{live.termLabel} {live.periodLabel}</p>
        <p className="mt-0.5 text-sm text-muted-foreground">
          {nextStart ? `${next.termLabel} ${next.periodLabel} starts by itself on ${longDate(nextStart)}.` : "The next term starts by itself on the date below."}
        </p>
      </div>

      <section className="space-y-3 p-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-foreground">Term dates</h3>
            <p className="text-xs text-muted-foreground">
              {schoolId ? "Your school’s own opening and closing dates." : "Every class, register and result moves to the new term on its start date."}
            </p>
          </div>
          {!schoolId && (
            <select aria-label="School year" value={year} onChange={(e) => showYear(e.target.value)} className={`${INPUT} sm:w-40`}>
              {years.map((y) => <option key={y}>{y}</option>)}
            </select>
          )}
        </div>
        {failed && (
          <p className="text-sm text-rose-700 dark:text-rose-300">
            The dates could not be loaded. <button type="button" onClick={() => void load()} className="font-bold text-primary">Try again</button>
          </p>
        )}
        {TERMS.map((n) => (
          <div key={n} className="grid grid-cols-2 items-center gap-2 sm:grid-cols-[8rem_1fr_1fr]">
            <span className="col-span-2 text-sm font-semibold text-foreground sm:col-span-1">{TERM_NAMES[n]}</span>
            {(["start", "end"] as const).map((side) => (
              <label key={side} className="text-xs text-muted-foreground">
                {side === "start" ? "Starts" : "Ends"}
                <input
                  type="date"
                  value={dates[`term${n}`]?.[side] ?? ""}
                  onChange={(e) => setDates((d) => ({ ...d, [`term${n}`]: { ...d[`term${n}`], [side]: e.target.value } }))}
                  className={`${INPUT} mt-1`}
                />
              </label>
            ))}
          </div>
        ))}
        <button type="button" onClick={() => void save()} disabled={busy || failed || !year} className={SAVE}>
          <Saving busy={busy} label="Save term dates" />
        </button>
      </section>

      {isAdmin && <PlatformRules />}
      {isAdmin && (
        <details>
          <summary className="min-h-11 cursor-pointer p-4 text-sm font-bold text-foreground">Work saved under the wrong term</summary>
          <SessionCorrection terms={terms} onDone={load} />
        </details>
      )}
    </div>
  );
}

type Values = Record<string, Record<string, unknown>>;

function PlatformRules() {
  const [values, setValues] = useState<Values | null>(null);
  const [saved, setSaved] = useState<Values>({});
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<RuleSection | null>(null);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const res = await fetch("/api/progression/operations-settings", { cache: "no-store" });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error);
      setValues(j.data);
      setSaved(j.data);
    } catch {
      setFailed(true);
    }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- first load of the saved rules
  useEffect(() => { void load(); }, [load]);

  const save = async (section: RuleSection) => {
    if (!values) return;
    setBusy(section);
    try {
      const res = await fetch("/api/progression/operations-settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ settings: { [section]: values[section] } }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error);
      setSaved((s) => ({ ...s, [section]: values[section] }));
      toast.success(`${PLATFORM_RULES[section].title}: saved`);
    } catch (cause) {
      toast.error((cause instanceof Error && cause.message) || "Not saved. Please try again.");
    } finally {
      setBusy(null);
    }
  };

  if (failed) {
    return (
      <p className="p-4 text-sm text-rose-700 dark:text-rose-300">
        The rules could not be loaded. <button type="button" onClick={() => void load()} className="font-bold text-primary">Try again</button>
      </p>
    );
  }
  if (!values) return <p className="p-4 text-sm text-muted-foreground">Loading the rules…</p>;

  return (
    <section className="space-y-2 p-4">
      <h3 className="text-sm font-bold text-foreground">Rules</h3>
      {RULE_SECTIONS.map((section) => {
        const { title, about } = PLATFORM_RULES[section];
        const rules = Object.entries(PLATFORM_RULES[section].rules) as Array<[string, Rule]>;
        const mine = values[section] ?? {};
        const changed = rules.some(([key]) => mine[key] !== saved[section]?.[key]);
        const wrong = rules.some(([key, rule]) => ruleProblem(rule, mine[key]));
        const set = (key: string, value: unknown) => setValues((v) => ({ ...v, [section]: { ...v?.[section], [key]: value } }));
        return (
          <details key={section} className="rounded-xl border border-border">
            <summary className="min-h-11 cursor-pointer px-4 py-3">
              <span className="text-sm font-bold text-foreground">{title}</span>
              {changed && <span className="ml-2 text-xs font-semibold text-amber-800 dark:text-amber-300">Not saved yet</span>}
              <span className="block text-xs text-muted-foreground">{about}</span>
            </summary>
            <div className="space-y-4 border-t border-border p-4">
              {rules.map(([key, rule]) => <RuleRow key={key} id={`${section}.${key}`} rule={rule} value={mine[key]} onChange={(v) => set(key, v)} />)}
              <button type="button" onClick={() => void save(section)} disabled={!changed || wrong || busy !== null} className={SAVE}>
                <Saving busy={busy === section} label="Save" />
              </button>
            </div>
          </details>
        );
      })}
    </section>
  );
}

function RuleRow({ id, rule, value, onChange }: { id: string; rule: Rule; value: unknown; onChange: (value: unknown) => void }) {
  const problem = ruleProblem(rule, value);
  if (rule.kind === "switch") {
    return (
      <label className="flex min-h-11 cursor-pointer items-start justify-between gap-4">
        <span>
          <span className="block text-sm font-semibold text-foreground">{rule.label}</span>
          {rule.help && <span className="block text-xs text-muted-foreground">{rule.help}</span>}
        </span>
        <input type="checkbox" checked={value === true} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 h-6 w-6 shrink-0 accent-primary" />
      </label>
    );
  }
  return (
    <div className="grid gap-1 sm:grid-cols-[1fr_14rem] sm:items-center sm:gap-4">
      <label htmlFor={id}>
        <span className="block text-sm font-semibold text-foreground">{rule.label}</span>
        {rule.help && <span className="block text-xs text-muted-foreground">{rule.help}</span>}
      </label>
      {rule.kind === "choice" ? (
        <select id={id} value={String(value)} onChange={(e) => onChange(e.target.value)} className={INPUT}>
          {rule.options.map(([option, label]) => <option key={option} value={option}>{label}</option>)}
        </select>
      ) : rule.kind === "text" && rule.lines ? (
        <textarea id={id} rows={4} value={String(value ?? "")} onChange={(e) => onChange(e.target.value)} className={`${INPUT} py-2 sm:col-span-2`} />
      ) : (
        <input
          id={id}
          type={rule.kind}
          {...(rule.kind === "number" ? { min: rule.min, max: rule.max, inputMode: "numeric" as const } : {})}
          value={value === null || value === undefined ? "" : String(value)}
          onChange={(e) => onChange(rule.kind === "number" ? (e.target.value === "" ? null : Number(e.target.value)) : e.target.value)}
          className={INPUT}
        />
      )}
      {problem && <p className="text-xs text-rose-700 dark:text-rose-300 sm:col-span-2">{problem}</p>}
    </div>
  );
}
