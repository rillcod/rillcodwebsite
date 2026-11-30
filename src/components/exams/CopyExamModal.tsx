'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import {
  ArrowPathIcon,
  CheckCircleIcon,
  DocumentDuplicateIcon,
  MagnifyingGlassIcon,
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
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [customTitle, setCustomTitle] = useState('');
  const [shuffleQuestions, setShuffleQuestions] = useState(true);
  const [activateImmediately, setActivateImmediately] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [createdCopies, setCreatedCopies] = useState<CreatedCopy[] | null>(null);

  useEffect(() => {
    if (!exam) return;
    setSelectedIds([]);
    setCustomTitle('');
    setSearch('');
    setShuffleQuestions(true);
    setActivateImmediately(false);
    setCreatedCopies(null);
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

  // Rank sibling classes (same school + same grade root) first for effortless teacher copying!
  const rankedClasses = useMemo(() => {
    const q = search.trim().toLowerCase();
    const eligible = classes.filter((c) => c.id !== exam?.class_id);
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
  }, [classes, exam?.class_id, exam?.school_id, search, sourceClass?.school_id, sourceRoot]);

  const suggestedSiblings = useMemo(() => {
    const sourceSchoolId = sourceClass?.school_id ?? exam?.school_id ?? null;
    if (!sourceRoot && !sourceSchoolId) return [];
    return rankedClasses.filter((c) => {
      const sameSchool = !sourceSchoolId || c.school_id === sourceSchoolId;
      const sameGrade = Boolean(sourceRoot && gradeRoot(c.name) === sourceRoot);
      return sameSchool && sameGrade;
    });
  }, [rankedClasses, sourceClass?.school_id, exam?.school_id, sourceRoot]);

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
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          target_class_ids: selectedIds,
          custom_title: customTitle.trim() || undefined,
          shuffle_questions: shuffleQuestions,
          activate_immediately: activateImmediately,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Could not copy exam');
      const created = (json.created ?? []) as CreatedCopy[];
      setCreatedCopies(created);
      onCopied?.(created);
      toast.success(
        `Copied exam to ${created.length} class${created.length === 1 ? '' : 'es'} (${
          shuffleQuestions ? 'shuffled per class' : 'exact order'
        }).`,
      );
    } catch (err: any) {
      toast.error(err?.message || 'Failed to copy exam');
    } finally {
      setSubmitting(false);
    }
  };

  const detailBase = kind === 'cbt' ? '/dashboard/cbt' : '/dashboard/exams';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-3 sm:p-4">
      <div className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-2xl border border-border bg-card shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-border bg-muted/20">
          <div className="min-w-0">
            <div className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-primary">
              <DocumentDuplicateIcon className="w-3.5 h-3.5" />
              Smart Copy to Another Class / Section
            </div>
            <h2 className="text-base font-black text-foreground truncate mt-0.5">{exam.title}</h2>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              Clones all questions &amp; settings with fresh attempts, smart class titles, and optional anti-cheat shuffling.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close copy exam modal"
            className="p-1.5 rounded-lg border border-border bg-card hover:bg-muted text-muted-foreground hover:text-foreground"
          >
            <XMarkIcon className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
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
                {createdCopies.map((c) => (
                  <div key={c.id} className="flex items-center justify-between gap-3 px-4 py-3 bg-card">
                    <div className="min-w-0">
                      <p className="text-xs font-black text-foreground truncate">{c.title}</p>
                      <p className="text-[10px] text-muted-foreground">
                        {c.class_name} · {c.question_count} questions · {c.is_active ? 'Published' : 'Draft'}
                      </p>
                    </div>
                    <Link
                      href={`${detailBase}/${c.id}`}
                      onClick={onClose}
                      className="shrink-0 px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-[10px] font-black uppercase tracking-wider"
                    >
                      Open →
                    </Link>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <>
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
              </div>

              {/* Class Selection List */}
              {loadingClasses ? (
                <div className="py-8 flex items-center justify-center gap-2 text-xs text-muted-foreground">
                  <ArrowPathIcon className="w-4 h-4 animate-spin text-primary" /> Loading your classes…
                </div>
              ) : rankedClasses.length === 0 ? (
                <p className="py-6 text-center text-xs text-muted-foreground">
                  No other classes found. Create another class or section first.
                </p>
              ) : (
                <div className="max-h-56 overflow-y-auto rounded-xl border border-border divide-y divide-border">
                  {rankedClasses.map((cls) => {
                    const checked = selectedIds.includes(cls.id);
                    const isSuggested = suggestedSiblings.some((s) => s.id === cls.id);
                    const previewTitle = smartRenameExamTitle(exam.title, sourceClass?.name, cls.name, customTitle);
                    return (
                      <label
                        key={cls.id}
                        className={`flex items-start gap-3 px-3.5 py-2.5 cursor-pointer transition-colors ${
                          checked ? 'bg-primary/10' : 'hover:bg-muted/40'
                        }`}
                      >
                        <input
                          type="checkbox"
                          aria-label={`Copy exam to ${cls.name}`}
                          checked={checked}
                          onChange={() => toggleClass(cls.id)}
                          className="mt-0.5 h-4 w-4 accent-primary"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-black text-foreground">{cls.name}</span>
                            {isSuggested && (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[9px] font-black uppercase">
                                Suggested Arm
                              </span>
                            )}
                            {cls.school_name && (
                              <span className="text-[10px] text-muted-foreground">{cls.school_name}</span>
                            )}
                          </div>
                          {checked && (
                            <p className="text-[10px] text-primary font-semibold truncate mt-0.5">
                              New title: &ldquo;{previewTitle}&rdquo;
                            </p>
                          )}
                        </div>
                      </label>
                    );
                  })}
                </div>
              )}

              {/* Smart Options */}
              <div className="rounded-xl border border-border bg-muted/20 p-3.5 space-y-3">
                <div>
                  <label className="block text-[10px] font-black uppercase tracking-widest text-muted-foreground mb-1">
                    Custom Base Title (optional — auto-renamed per class if blank)
                  </label>
                  <input
                    type="text"
                    aria-label="Optional custom base title for copied exams"
                    value={customTitle}
                    onChange={(e) => setCustomTitle(e.target.value)}
                    placeholder={`Auto: ${exam.title}`}
                    className="w-full px-3 py-2 rounded-lg border border-border bg-background text-xs text-foreground"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-4">
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-bold text-foreground">
                    <input
                      type="checkbox"
                      aria-label="Shuffle question order for each copied class"
                      checked={shuffleQuestions}
                      onChange={(e) => setShuffleQuestions(e.target.checked)}
                      className="h-3.5 w-3.5 accent-primary"
                    />
                    <span>Shuffle question order per class (anti-cheat)</span>
                  </label>
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-bold text-foreground">
                    <input
                      type="checkbox"
                      aria-label="Publish copied exams immediately"
                      checked={activateImmediately}
                      onChange={(e) => setActivateImmediately(e.target.checked)}
                      className="h-3.5 w-3.5 accent-primary"
                    />
                    <span>Publish immediately (otherwise Draft)</span>
                  </label>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-t border-border bg-muted/20">
          {createdCopies ? (
            <button
              type="button"
              onClick={onClose}
              className="ml-auto px-5 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-black uppercase tracking-wider"
            >
              Done
            </button>
          ) : (
            <>
              <span className="text-xs font-bold text-muted-foreground">
                {selectedIds.length} target class{selectedIds.length === 1 ? '' : 'es'} selected
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl border border-border bg-card hover:bg-muted text-xs font-bold text-foreground"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleCopy}
                  disabled={submitting || selectedIds.length === 0}
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-primary hover:bg-primary/90 disabled:opacity-40 text-primary-foreground text-xs font-black uppercase tracking-wider"
                >
                  {submitting ? <ArrowPathIcon className="w-3.5 h-3.5 animate-spin" /> : <DocumentDuplicateIcon className="w-3.5 h-3.5" />}
                  {submitting ? 'Copying…' : `Copy to ${selectedIds.length || 1} Class${selectedIds.length === 1 ? '' : 'es'}`}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
