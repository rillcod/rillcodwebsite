'use client';

import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { toast } from 'sonner';
import {
  ArrowPathIcon,
  CheckCircleIcon,
  ClipboardIcon,
  ClockIcon,
  DocumentDuplicateIcon,
  MagnifyingGlassIcon,
  PrinterIcon,
  SparklesIcon,
  XMarkIcon,
} from '@/lib/icons';
import { compactClassDisplayName, smartRenameExamTitle } from '@/lib/exams/copy-helpers';

export interface CopyExamTarget {
  id: string;
  title: string;
  class_id?: string | null;
  school_id?: string | null;
  questionCount?: number;
}

interface ClassOption {
  id: string;
  name: string;
  school_id?: string | null;
  school_name?: string | null;
  program_name?: string | null;
  student_count?: number;
}

interface CreatedCopy {
  id: string;
  title: string;
  class_id: string;
  class_name: string;
  question_count: number;
  is_active: boolean;
  enrolled_students?: number;
}

interface CopyExamModalProps {
  kind: 'written' | 'cbt';
  exam: CopyExamTarget | null;
  onClose: () => void;
  onCopied?: (created: CreatedCopy[]) => void;
}

function gradeRoot(name: string): string {
  const m = compactClassDisplayName(name).match(/\b((?:KG|Nursery|Basic|Primary|Pry|Grade|Year|JSS|JS|SSS?)\s*\d+)/i);
  return m ? m[1].toLowerCase().replace(/\s+/g, '') : '';
}

export function CopyExamModal({ kind, exam, onClose, onCopied }: CopyExamModalProps) {
  const [classes, setClasses] = useState<ClassOption[]>([]);
  const [loadingClasses, setLoadingClasses] = useState(false);
  const [search, setSearch] = useState('');
  const [schoolFilter, setSchoolFilter] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [titleOverrides, setTitleOverrides] = useState<Record<string, string>>({});
  const [customTitle, setCustomTitle] = useState('');
  const [showTiming, setShowTiming] = useState(false);
  const [durationMins, setDurationMins] = useState('');
  const [passingScore, setPassingScore] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [shuffleQuestions, setShuffleQuestions] = useState(true);
  const [activateImmediately, setActivateImmediately] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [publishingId, setPublishingId] = useState<string | null>(null);
  const [createdCopies, setCreatedCopies] = useState<CreatedCopy[] | null>(null);
  const [copiedIds, setCopiedIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!exam) return;
    setSelectedIds([]);
    setTitleOverrides({});
    setCustomTitle('');
    setSearch('');
    setSchoolFilter('');
    setShowTiming(false);
    setDurationMins('');
    setPassingScore('');
    setStartDate('');
    setEndDate('');
    setShuffleQuestions(true);
    setActivateImmediately(false);
    setCreatedCopies(null);
    setCopiedIds(new Set());
    setLoadingClasses(true);

    fetch('/api/classes?limit=300', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((json) => {
        const raw = (json.data ?? json.classes ?? []) as any[];
        const normalized: ClassOption[] = raw.map((c) => ({
          id: c.id,
          name: c.name || 'Unnamed Class',
          school_id: c.school_id ?? null,
          school_name: c.schools?.name ?? c.school_name ?? null,
          program_name: c.programs?.name ?? c.program_name ?? null,
          student_count: Number(c.current_students ?? c.student_count ?? 0),
        }));
        setClasses(normalized);
      })
      .catch(() => setClasses([]))
      .finally(() => setLoadingClasses(false));
  }, [exam]);

  const sourceClass = useMemo(
    () => (exam?.class_id ? classes.find((c) => c.id === exam.class_id) ?? null : null),
    [classes, exam?.class_id],
  );

  const sourceRoot = useMemo(
    () => gradeRoot(sourceClass?.name || exam?.title || ''),
    [sourceClass?.name, exam?.title],
  );

  // Distinct schools for multi-school teacher filter pills
  const schoolPills = useMemo(() => {
    const map = new Map<string, { id: string; name: string; count: number }>();
    for (const c of classes) {
      if (c.id === exam?.class_id || !c.school_id || !c.school_name) continue;
      const cur = map.get(c.school_id) ?? { id: c.school_id, name: c.school_name, count: 0 };
      cur.count += 1;
      map.set(c.school_id, cur);
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [classes, exam?.class_id]);

  // Rank sibling classes (same school + same grade root) first
  const rankedClasses = useMemo(() => {
    const q = search.trim().toLowerCase();
    const eligible = classes.filter((c) => {
      if (c.id === exam?.class_id) return false;
      if (schoolFilter && c.school_id !== schoolFilter) return false;
      return true;
    });
    const filtered = q
      ? eligible.filter(
          (c) =>
            c.name.toLowerCase().includes(q) ||
            (c.school_name || '').toLowerCase().includes(q) ||
            (c.program_name || '').toLowerCase().includes(q),
        )
      : eligible;

    const sourceSchoolId = sourceClass?.school_id ?? exam?.school_id ?? null;

    return [...filtered].sort((a, b) => {
      const aSameSchool = sourceSchoolId && a.school_id === sourceSchoolId ? 0 : 1;
      const bSameSchool = sourceSchoolId && b.school_id === sourceSchoolId ? 0 : 1;
      if (aSameSchool !== bSameSchool) return aSameSchool - bSameSchool;

      const aSameGrade = sourceRoot && gradeRoot(a.name) === sourceRoot ? 0 : 1;
      const bSameGrade = sourceRoot && gradeRoot(b.name) === sourceRoot ? 0 : 1;
      if (aSameGrade !== bSameGrade) return aSameGrade - bSameGrade;

      return a.name.localeCompare(b.name);
    });
  }, [classes, exam?.class_id, exam?.school_id, search, schoolFilter, sourceClass?.school_id, sourceRoot]);

  const suggestedSiblings = useMemo(() => {
    const sourceSchoolId = sourceClass?.school_id ?? exam?.school_id ?? null;
    if (!sourceRoot && !sourceSchoolId) return [];
    return rankedClasses.filter((c) => {
      if (copiedIds.has(c.id)) return false;
      const sameSchool = !sourceSchoolId || c.school_id === sourceSchoolId;
      const sameGrade = Boolean(sourceRoot && gradeRoot(c.name) === sourceRoot);
      return sameSchool && sameGrade;
    });
  }, [rankedClasses, sourceClass?.school_id, exam?.school_id, sourceRoot, copiedIds]);

  if (!exam) return null;

  const toggleClass = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : prev.length >= 12 ? prev : [...prev, id],
    );
  };

  const selectSuggestedSiblings = () => {
    const ids = suggestedSiblings.slice(0, 12).map((c) => c.id);
    setSelectedIds(ids);
    toast.success(`Selected ${ids.length} sibling class${ids.length === 1 ? '' : 'es'}.`);
  };

  const handleCopy = async () => {
    if (selectedIds.length === 0) {
      toast.error('Select at least one target class or section.');
      return;
    }
    setSubmitting(true);
    try {
      const endpoint = kind === 'cbt' ? `/api/cbt/exams/${exam.id}/copy` : `/api/exams/${exam.id}/copy`;
      const cleanOverrides: Record<string, string> = {};
      for (const id of selectedIds) {
        const ov = titleOverrides[id]?.trim();
        if (ov && ov.length >= 3) cleanOverrides[id] = ov;
      }
      const payload: Record<string, unknown> = {
        target_class_ids: selectedIds,
        custom_title: customTitle.trim() || undefined,
        title_overrides: Object.keys(cleanOverrides).length > 0 ? cleanOverrides : undefined,
        shuffle_questions: shuffleQuestions,
        activate_immediately: activateImmediately,
      };
      const dur = parseInt(durationMins, 10);
      if (Number.isFinite(dur) && dur >= 1) payload.duration_minutes = dur;
      const pass = parseFloat(passingScore);
      if (Number.isFinite(pass) && pass >= 0 && pass <= 100) payload.passing_score = pass;
      if (kind === 'cbt') {
        if (startDate) payload.start_date = new Date(startDate).toISOString();
        if (endDate) payload.end_date = new Date(endDate).toISOString();
      }

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Could not copy exam');
      const created = (json.created ?? []) as CreatedCopy[];
      setCreatedCopies(created);
      setCopiedIds((prev) => new Set([...prev, ...created.map((c) => c.class_id)]));
      onCopied?.(created);
      toast.success(
        `Copied exam to ${created.length} class${created.length === 1 ? '' : 'es'}.`,
      );
    } catch (err: any) {
      toast.error(err?.message || 'Failed to copy exam');
    } finally {
      setSubmitting(false);
    }
  };

  const detailBase = kind === 'cbt' ? '/dashboard/cbt' : '/dashboard/exams';

  const copyStudentLink = (copyId: string, title: string) => {
    const link = `${window.location.origin}${detailBase}/${copyId}/take`;
    navigator.clipboard.writeText(link);
    toast.success(`Student link copied for "${title}".`);
  };

  const publishCopyNow = async (copy: CreatedCopy) => {
    setPublishingId(copy.id);
    try {
      const res = await fetch(
        kind === 'cbt' ? `/api/cbt/exams/${copy.id}` : `/api/exams/${copy.id}`,
        {
          method: kind === 'cbt' ? 'PATCH' : 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ is_active: true }),
        },
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Could not publish exam');
      setCreatedCopies((prev) =>
        prev ? prev.map((c) => (c.id === copy.id ? { ...c, is_active: true } : c)) : prev,
      );
      toast.success(`Published "${copy.title}" — students can see it now!`);
    } catch (err: any) {
      toast.error(err?.message || 'Could not publish exam');
    } finally {
      setPublishingId(null);
    }
  };

  const modalContent = (
    <div
      className="fixed inset-0 z-[130] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Copy exam to another class or section"
    >
      <div className="w-full max-w-2xl max-h-[92dvh] sm:max-h-[88dvh] flex flex-col rounded-t-3xl sm:rounded-2xl border border-border bg-card shadow-2xl overflow-hidden pb-[env(safe-area-inset-bottom)]">
        {/* Header */}
        <div className="flex shrink-0 items-start justify-between gap-3 px-4 sm:px-5 py-3.5 border-b border-border bg-muted/20">
          <div className="min-w-0">
            <div className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-primary">
              <DocumentDuplicateIcon className="w-3.5 h-3.5" />
              Copy to Another Class / Section
            </div>
            <h2 className="text-sm sm:text-base font-black text-foreground truncate mt-0.5">{exam.title}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close copy exam modal"
            className="p-2 rounded-xl border border-border bg-card hover:bg-muted text-muted-foreground hover:text-foreground shrink-0"
          >
            <XMarkIcon className="w-4 h-4" />
          </button>
        </div>

        {/* Body (single smooth scroll area so nothing is ever clipped on mobile) */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-4">
          {createdCopies ? (
            <div className="space-y-3">
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 flex items-start gap-3">
                <CheckCircleIcon className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-black text-foreground">
                    Created {createdCopies.length} Exam Cop{createdCopies.length === 1 ? 'y' : 'ies'}!
                  </p>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Every copy has its own class link, zero old attempts, and {createdCopies[0]?.question_count ?? 0} questions ready.
                  </p>
                </div>
              </div>
              <div className="divide-y divide-border rounded-xl border border-border overflow-hidden">
                {createdCopies.map((c) => {
                  const stuCount = c.enrolled_students ?? 0;
                  return (
                    <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 bg-card">
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <p className="text-xs font-black text-foreground truncate">{c.title}</p>
                        <p className="text-[10px] text-muted-foreground">
                          {c.class_name} · {c.question_count} questions
                        </p>
                        <p className={`text-[10px] font-bold ${
                          c.is_active
                            ? stuCount > 0
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-amber-700 dark:text-amber-400'
                            : 'text-amber-700 dark:text-amber-400'
                        }`}>
                          {c.is_active
                            ? stuCount > 0
                              ? `✓ Live — visible to ${stuCount} student${stuCount === 1 ? '' : 's'} in this class`
                              : '⚠ Live, but 0 active students are placed in this class yet'
                            : `Draft (hidden from ${stuCount} student${stuCount === 1 ? '' : 's'} until published)`}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                        {!c.is_active && c.question_count > 0 && (
                          <button
                            type="button"
                            disabled={publishingId === c.id}
                            onClick={() => void publishCopyNow(c)}
                            className="px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[10px] font-black uppercase tracking-wider disabled:opacity-50"
                          >
                            {publishingId === c.id ? 'Publishing…' : 'Publish Now'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => copyStudentLink(c.id, c.title)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-border bg-muted/40 hover:bg-muted text-foreground text-[10px] font-bold"
                          title="Copy student exam link"
                        >
                          <ClipboardIcon className="w-3.5 h-3.5" /> Link
                        </button>
                        {kind === 'cbt' && (
                          <Link
                            href={`${detailBase}/${c.id}?print=1`}
                            onClick={onClose}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-border bg-muted/40 hover:bg-muted text-foreground text-[10px] font-bold"
                            title="Print 2-page PDF"
                          >
                            <PrinterIcon className="w-3.5 h-3.5" /> PDF
                          </Link>
                        )}
                        <Link
                          href={`${detailBase}/${c.id}`}
                          onClick={onClose}
                          className="px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-[10px] font-black uppercase tracking-wider"
                        >
                          Open →
                        </Link>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <>
              {/* Multi-School Filter Pills (when teacher has >1 school) */}
              {schoolPills.length > 1 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSchoolFilter('')}
                    className={`px-2.5 py-1 rounded-full text-[10px] font-black border transition-colors ${
                      !schoolFilter
                        ? 'bg-primary text-primary-foreground border-primary'
                        : 'bg-card text-muted-foreground border-border hover:text-foreground'
                    }`}
                  >
                    All Schools ({classes.filter((c) => c.id !== exam.class_id).length})
                  </button>
                  {schoolPills.map((sp) => (
                    <button
                      key={sp.id}
                      type="button"
                      onClick={() => setSchoolFilter(schoolFilter === sp.id ? '' : sp.id)}
                      className={`px-2.5 py-1 rounded-full text-[10px] font-black border transition-colors ${
                        schoolFilter === sp.id
                          ? 'bg-primary text-primary-foreground border-primary'
                          : 'bg-card text-foreground border-border hover:border-primary/40'
                      }`}
                    >
                      {sp.name} ({sp.count})
                    </button>
                  ))}
                </div>
              )}

              {/* Search + 1-Tap Sibling Arms */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[200px]">
                  <MagnifyingGlassIcon className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    aria-label="Search target classes or sections"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search target class, section, or school…"
                    className="w-full pl-9 pr-3 py-2 rounded-xl border border-border bg-background text-xs text-foreground focus:outline-none focus:border-primary"
                  />
                </div>
                {suggestedSiblings.length > 0 && (
                  <button
                    type="button"
                    onClick={selectSuggestedSiblings}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-primary/10 border border-primary/25 text-primary text-[11px] font-black hover:bg-primary/15"
                  >
                    <SparklesIcon className="w-3.5 h-3.5" />
                    Select Sibling Arms ({suggestedSiblings.length})
                  </button>
                )}
                {selectedIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedIds([])}
                    className="px-2.5 py-2 rounded-xl border border-border text-[11px] font-bold text-muted-foreground hover:text-foreground"
                  >
                    Clear ({selectedIds.length})
                  </button>
                )}
              </div>

              {/* Class Selection List with Inline Title Customization */}
              {loadingClasses ? (
                <div className="py-8 flex items-center justify-center gap-2 text-xs text-muted-foreground">
                  <ArrowPathIcon className="w-4 h-4 animate-spin text-primary" /> Loading your classes…
                </div>
              ) : rankedClasses.length === 0 ? (
                <p className="py-6 text-center text-xs text-muted-foreground">
                  No other classes match this filter.
                </p>
              ) : (
                <div className="rounded-xl border border-border divide-y divide-border">
                  {rankedClasses.map((cls) => {
                    const checked = selectedIds.includes(cls.id);
                    const isSuggested = suggestedSiblings.some((s) => s.id === cls.id);
                    const alreadyCopied = copiedIds.has(cls.id);
                    const autoTitle = smartRenameExamTitle(exam.title, sourceClass?.name, cls.name, customTitle);
                    return (
                      <div
                        key={cls.id}
                        className={`px-3.5 py-2.5 transition-colors ${checked ? 'bg-primary/8' : 'hover:bg-muted/40'}`}
                      >
                        <label className="flex items-start gap-3 cursor-pointer">
                          <input
                            type="checkbox"
                            aria-label={`Copy exam to ${cls.name}`}
                            checked={checked}
                            onChange={() => toggleClass(cls.id)}
                            className="mt-0.5 h-4 w-4 accent-primary"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-xs font-black text-foreground">{cls.name}</span>
                              {isSuggested && (
                                <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[9px] font-black uppercase">
                                  Sibling Arm
                                </span>
                              )}
                              {alreadyCopied && (
                                <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-700 dark:text-sky-300 text-[9px] font-black uppercase">
                                  Copied ✓
                                </span>
                              )}
                              {cls.student_count ? (
                                <span className="text-[10px] font-semibold text-muted-foreground">
                                  · {cls.student_count} student{cls.student_count === 1 ? '' : 's'}
                                </span>
                              ) : null}
                              {cls.school_name && !schoolFilter && (
                                <span className="text-[10px] text-muted-foreground">· {cls.school_name}</span>
                              )}
                            </div>
                          </div>
                        </label>
                        {checked && (
                          <div className="mt-2 pl-7">
                            <input
                              type="text"
                              aria-label={`Custom title for ${cls.name}`}
                              value={titleOverrides[cls.id] ?? autoTitle}
                              onChange={(e) =>
                                setTitleOverrides((prev) => ({ ...prev, [cls.id]: e.target.value }))
                              }
                              className="w-full px-2.5 py-1 rounded-lg border border-primary/30 bg-background text-[11px] font-semibold text-foreground focus:outline-none focus:border-primary"
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Smart Options + Collapsible Timing & Schedule */}
              <div className="rounded-xl border border-border bg-muted/20 p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-4">
                    <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-bold text-foreground">
                      <input
                        type="checkbox"
                        aria-label="Shuffle question order for each copied class"
                        checked={shuffleQuestions}
                        onChange={(e) => setShuffleQuestions(e.target.checked)}
                        className="h-3.5 w-3.5 accent-primary"
                      />
                      <span>Shuffle per class (anti-cheat)</span>
                    </label>
                    <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-bold text-foreground">
                      <input
                        type="checkbox"
                        aria-label="Publish copied exams immediately"
                        checked={activateImmediately}
                        onChange={(e) => setActivateImmediately(e.target.checked)}
                        className="h-3.5 w-3.5 accent-primary"
                      />
                      <span>Publish immediately</span>
                    </label>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowTiming((v) => !v)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-border bg-card hover:bg-muted text-[10px] font-black uppercase text-foreground"
                  >
                    <ClockIcon className="w-3.5 h-3.5 text-primary" />
                    {showTiming ? 'Hide Timing' : 'Adjust Timing / Title'}
                  </button>
                </div>

                {showTiming && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-border">
                    <div className="sm:col-span-2">
                      <label className="block text-[10px] font-black uppercase tracking-widest text-muted-foreground mb-1">
                        Base Title Override (optional)
                      </label>
                      <input
                        type="text"
                        aria-label="Optional custom base title for copied exams"
                        value={customTitle}
                        onChange={(e) => setCustomTitle(e.target.value)}
                        placeholder={`Auto: ${exam.title}`}
                        className="w-full px-3 py-1.5 rounded-lg border border-border bg-background text-xs text-foreground"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-black uppercase tracking-widest text-muted-foreground mb-1">
                        Duration (mins, optional)
                      </label>
                      <input
                        type="number"
                        aria-label="Override duration in minutes"
                        min={1}
                        max={600}
                        value={durationMins}
                        onChange={(e) => setDurationMins(e.target.value)}
                        placeholder="Keep source duration"
                        className="w-full px-3 py-1.5 rounded-lg border border-border bg-background text-xs text-foreground"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-black uppercase tracking-widest text-muted-foreground mb-1">
                        Pass Score (%, optional)
                      </label>
                      <input
                        type="number"
                        aria-label="Override passing score percentage"
                        min={0}
                        max={100}
                        value={passingScore}
                        onChange={(e) => setPassingScore(e.target.value)}
                        placeholder="Keep source pass %"
                        className="w-full px-3 py-1.5 rounded-lg border border-border bg-background text-xs text-foreground"
                      />
                    </div>
                    {kind === 'cbt' && (
                      <>
                        <div>
                          <label className="block text-[10px] font-black uppercase tracking-widest text-muted-foreground mb-1">
                            New Start Window (optional)
                          </label>
                          <input
                            type="datetime-local"
                            aria-label="Override CBT start date and time"
                            value={startDate}
                            onChange={(e) => setStartDate(e.target.value)}
                            className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-background text-xs text-foreground"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-black uppercase tracking-widest text-muted-foreground mb-1">
                            New Close Window (optional)
                          </label>
                          <input
                            type="datetime-local"
                            aria-label="Override CBT end date and time"
                            value={endDate}
                            onChange={(e) => setEndDate(e.target.value)}
                            className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-background text-xs text-foreground"
                          />
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* Footer — always visible above mobile safe area */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 px-4 sm:px-5 py-3 border-t border-border bg-card">
          {createdCopies ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setCreatedCopies(null);
                  setSelectedIds([]);
                }}
                className="px-4 py-2.5 rounded-xl border border-border bg-card hover:bg-muted text-xs font-bold text-foreground"
              >
                Copy to More
              </button>
              <button
                type="button"
                onClick={onClose}
                className="px-5 py-2.5 rounded-xl bg-primary text-primary-foreground text-xs font-black uppercase tracking-wider"
              >
                Done
              </button>
            </>
          ) : (
            <>
              <span className="text-xs font-bold text-muted-foreground">
                {selectedIds.length} class{selectedIds.length === 1 ? '' : 'es'} selected
              </span>
              <div className="flex items-center gap-2 ml-auto">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3.5 py-2.5 rounded-xl border border-border bg-card hover:bg-muted text-xs font-bold text-foreground"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleCopy}
                  disabled={submitting || selectedIds.length === 0}
                  className="inline-flex items-center gap-2 px-4 sm:px-5 py-2.5 rounded-xl bg-primary hover:bg-primary/90 disabled:opacity-40 text-primary-foreground text-xs font-black uppercase tracking-wider"
                >
                  {submitting ? <ArrowPathIcon className="w-3.5 h-3.5 animate-spin" /> : <DocumentDuplicateIcon className="w-3.5 h-3.5" />}
                  {submitting ? 'Copying…' : `Copy (${selectedIds.length || 0})`}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
}
