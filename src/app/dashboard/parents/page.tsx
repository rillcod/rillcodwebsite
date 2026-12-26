'use client';

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { PeopleTabs } from '@/components/people/PeopleTabs';
import { PeopleTools, MAIN_BUTTON, PLAIN_BUTTON } from '@/components/people/PeopleList';
import { ClassListMaker } from '@/components/classes/ClassListMaker';
import type { ListStudent } from '@/lib/classes/class-list';
import { useAuth } from '@/contexts/auth-context';
import { PlusIcon, XMarkIcon, PencilSquareIcon, ClipboardIcon, KeyIcon, ArrowUpTrayIcon, TrashIcon } from '@/lib/icons';

import {
  Parent,
  Student,
  Teacher,
  LinkedChild,
  StudentPicker,
  ParentForm,
} from '@/components/parents/ParentForm';


function CopyButton({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={() => { navigator.clipboard.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 2000); }}
      className="flex items-center gap-1 px-2 py-1 text-[10px] font-black uppercase tracking-widest border border-border hover:border-primary/50 text-muted-foreground hover:text-primary transition-all"
    >
      <ClipboardIcon className="w-3 h-3" />
      {copied ? 'Copied!' : 'Copy'}
    </button>
  );
}

// ── Link-to-student modal ─────────────────────────────────────────────────────
function LinkStudentModal({

  parent,
  students,
  teachers,
  schools,
  officialClasses,
  defaultSchool,
  onClose,
  onSaved,
}: {
  parent: Parent;
  students: Student[];
  teachers: Teacher[];
  schools: string[];
  officialClasses?: { name: string; school_name: string | null }[];
  defaultSchool?: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { profile } = useAuth();
  // Sync selectedSchool whenever defaultSchool arrives (profile may load async)
  const [selectedSchool, setSelectedSchool] = useState(defaultSchool ?? '');
  useEffect(() => {
    if (defaultSchool) setSelectedSchool(defaultSchool);
  }, [defaultSchool]);  
  // Auto-select current user in teacher dropdown if they are a teacher
  const [selectedTeacherId, setSelectedTeacherId] = useState('');
  useEffect(() => {
    if (profile?.role === 'teacher' && profile.id && !selectedTeacherId) {
      setSelectedTeacherId(profile.id);
    }
  }, [profile?.role, profile?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const [studentId, setStudentId] = useState('');
  const [selectedClass, setSelectedClass] = useState('');
  useEffect(() => {
    const t = teachers.find(x => x.id === selectedTeacherId);
    if (t?.section_class && !selectedClass) setSelectedClass(t.section_class);
  }, [selectedTeacherId, teachers, selectedClass]);
  const classList = useMemo(() => {
    const set = new Set<string>();
    // Add official classes from database — filtered by selected school
    if (officialClasses) {
      officialClasses
        .filter(c => !selectedSchool || c.school_name?.toLowerCase() === selectedSchool.toLowerCase())
        .forEach(c => set.add(c.name));
    }
    // Also derive classes from loaded students for this school
    students.filter(s => !selectedSchool || s.school_name?.toLowerCase() === selectedSchool.toLowerCase()).forEach(s => {
      if (s.current_class) set.add(s.current_class);
      if (s.section) set.add(s.section);
      if (s.grade_level) set.add(s.grade_level);
    });
    return Array.from(set).sort();
  }, [students, selectedSchool, officialClasses]);

  const [relationship, setRelationship] = useState('Guardian');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!studentId) { setError('Select a student'); return; }
    setSaving(true); setError(null);
    try {
      const res = await fetch('/api/parents/manage', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ parent_id: parent.id, student_id: studentId, relationship }),
      });
      if (!res.ok) { const j = await res.json(); throw new Error(j.error); }
      onSaved(); onClose();
    } catch (err: any) {
      setError(err.message ?? 'Failed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mobile-native-dialog fixed inset-0 z-50 flex items-center justify-center p-4 bg-foreground/35 backdrop-blur-sm">
      <div role="dialog" aria-modal="true" className="w-full max-w-sm bg-card border border-border shadow-2xl max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between px-6 py-4 border-b border-border">
          <h2 className="text-sm font-black uppercase tracking-widest text-foreground">Link Student</h2>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground"><XMarkIcon className="w-5 h-5" /></button>
        </div>
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <p className="text-xs text-muted-foreground">
            Linking to: <span className="text-foreground font-bold">{parent.full_name}</span>
          </p>
          {error && <p className="text-xs text-rose-600 dark:text-rose-400 bg-rose-500/10 border border-rose-500/20 px-3 py-2">{error}</p>}
          <div>
            <label className="text-[10px] font-black text-muted-foreground uppercase tracking-widest block mb-1.5">
              School {schools.length === 1 ? <span className="text-muted-foreground normal-case font-normal">(locked)</span> : ''}
            </label>
            <select
              value={selectedSchool}
              onChange={e => { setSelectedSchool(e.target.value); setSelectedTeacherId(''); setStudentId(''); }}
              disabled={schools.length <= 1 && profile?.role !== 'admin'}
              className="w-full px-4 py-2.5 bg-background border border-border text-sm text-foreground focus:outline-none focus:border-primary transition-colors disabled:opacity-60"
            >
              {schools.length === 0 && <option value="">— No Schools Available —</option>}
              {(profile?.role === 'admin' || !selectedSchool) && <option value="">— Select School —</option>}
              {schools.map(s => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          {teachers.length > 0 && (
            <div>
              <label className="text-[10px] font-black text-muted-foreground uppercase tracking-widest block mb-1.5">
                Assigned Teacher <span className="text-muted-foreground normal-case font-normal">(optional)</span>
              </label>
              <select
                value={selectedTeacherId}
                disabled={profile?.role === 'teacher'}
                onChange={e => { setSelectedTeacherId(e.target.value); setStudentId(''); }}
                className="w-full px-4 py-2.5 bg-background border border-border text-sm text-foreground focus:outline-none focus:border-primary transition-colors disabled:opacity-60"
              >
                {profile?.role === 'admin' && <option value="">— All Teachers —</option>}
                {teachers
                  .filter(t => (!selectedSchool || t.school_name === selectedSchool) && (profile?.role !== 'teacher' || t.id === profile?.id))
                  .map(t => (
                    <option key={t.id} value={t.id}>
                      {t.full_name}{t.id === profile?.id ? ' (You)' : ''}{t.section_class ? ` · ${t.section_class}` : ''}
                    </option>
                  ))}
              </select>
            </div>
          )}
          <div>
            <label className="text-[10px] font-black text-muted-foreground uppercase tracking-widest block mb-1.5 flex items-center gap-1.5">
              Class / Category
              <span className="text-muted-foreground normal-case font-normal text-[9px]">(optional filter)</span>
            </label>
            <select
              value={selectedClass}
              onChange={e => { setSelectedClass(e.target.value); setStudentId(''); }}
              className="w-full px-4 py-2.5 bg-background border border-border text-sm text-foreground focus:outline-none focus:border-primary transition-colors"
            >
              <option value="">— All Students in School —</option>
              {classList.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
            {!selectedClass && selectedSchool && <p className="text-[9px] text-muted-foreground mt-1">Showing all students for this school.</p>}
          </div>

          <div>
            <label className="text-[10px] font-black text-muted-foreground uppercase tracking-widest block mb-1.5">Student</label>
            <StudentPicker
              students={students}
              schoolFilter={selectedSchool}
              classFilter={selectedClass || teachers.find(t => t.id === selectedTeacherId)?.section_class || undefined}
              value={studentId}
              onChange={setStudentId}
            />
          </div>
          <div>
            <label className="text-[10px] font-black text-muted-foreground uppercase tracking-widest block mb-1.5">Relationship</label>
            <select value={relationship} onChange={e => setRelationship(e.target.value)}
              className="w-full px-4 py-2.5 bg-background border border-border text-sm text-foreground focus:outline-none focus:border-primary">
              {['Guardian', 'Father', 'Mother', 'Sibling', 'Uncle', 'Aunt', 'Other'].map(r => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>
          </div>
          <div className="flex gap-3 pt-2">
            <button type="button" onClick={onClose}
              className="flex-1 px-4 py-2.5 border border-border text-xs font-black uppercase tracking-widest text-muted-foreground hover:text-foreground transition-all">Cancel</button>
            <button type="submit" disabled={saving}
              className="flex-1 px-4 py-2.5 bg-primary hover:bg-primary disabled:opacity-50 text-primary-foreground text-xs font-black uppercase tracking-widest transition-all">
              {saving ? 'Linking…' : 'Link'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface ImportRow { full_name: string; email: string; phone: string; student_name: string; relationship: string }

function BulkImportModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [step, setStep] = useState<'upload' | 'preview' | 'results'>('upload');
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [results, setResults] = useState<any[]>([]);
  const [summary, setSummary] = useState<{ created: number; skipped: number; errors: number } | null>(null);
  const [importing, setImporting] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const parseCSV = (text: string): ImportRow[] => {
    const lines = text.trim().split('\n').filter(l => l.trim());
    if (lines.length < 2) throw new Error('CSV must have a header row and at least one data row.');
    const headers = lines[0].split(',').map(h => h.trim().toLowerCase().replace(/[^a-z_]/g, '').replace(/ /g, '_'));
    return lines.slice(1).map(line => {
      const cols = line.split(',').map(c => c.trim().replace(/^"|"$/g, ''));
      const get = (keys: string[]) => {
        for (const k of keys) {
          const idx = headers.indexOf(k);
          if (idx >= 0 && cols[idx]) return cols[idx];
        }
        return '';
      };
      return {
        full_name: get(['full_name', 'name', 'parent_name']),
        email: get(['email', 'parent_email']),
        phone: get(['phone', 'phone_number', 'mobile']),
        student_name: get(['student_name', 'child_name', 'child']),
        relationship: get(['relationship', 'relation']) || 'Guardian',
      };
    }).filter(r => r.email || r.full_name);
  };

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setParseError(null);
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const parsed = parseCSV(ev.target?.result as string);
        if (parsed.length === 0) throw new Error('No valid rows found.');
        setRows(parsed);
        setStep('preview');
      } catch (err: any) {
        setParseError(err.message);
      }
    };
    reader.readAsText(file);
  };

  const handleImport = async () => {
    setImporting(true);
    try {
      const res = await fetch('/api/parents/bulk-import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rows }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setResults(json.results ?? []);
      setSummary(json.summary);
      setStep('results');
      onDone();
    } catch (err: any) {
      setParseError(err.message ?? 'Import failed');
    } finally {
      setImporting(false);
    }
  };

  const downloadTemplate = () => {
    const csv = 'full_name,email,phone,student_name,relationship\nJohn Doe,john@example.com,+234 801 234 5678,Jane Doe,Father\nMary Smith,mary@example.com,,Tom Smith,Mother';
    const blob = new Blob([csv], { type: 'text/csv' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
    a.download = 'parent-import-template.csv'; a.click();
  };

  return (
    <div className="mobile-native-dialog fixed inset-0 z-50 flex items-center justify-center p-4 bg-foreground/35 backdrop-blur-sm">
      <div role="dialog" aria-modal="true" className="w-full max-w-2xl bg-card border border-border shadow-2xl max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between px-6 py-4 border-b border-border sticky top-0 bg-card z-10">
          <h2 className="text-sm font-black uppercase tracking-widest text-foreground">Bulk Import Parents</h2>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground transition-colors">
            <XMarkIcon className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {/* Step: Upload */}
          {step === 'upload' && (
            <div className="space-y-4">
              <div className="bg-primary/5 border border-primary/20 p-4 space-y-2">
                <p className="text-xs font-black text-primary uppercase tracking-widest">CSV Format</p>
                <p className="text-xs text-muted-foreground">
                  Columns: <code className="bg-muted px-1 text-foreground text-[11px]">full_name</code>,{' '}
                  <code className="bg-muted px-1 text-foreground text-[11px]">email</code>,{' '}
                  <code className="bg-muted px-1 text-foreground text-[11px]">phone</code> (required),{' '}
                  <code className="bg-muted px-1 text-foreground text-[11px]">student_name</code> (optional),{' '}
                  <code className="bg-muted px-1 text-foreground text-[11px]">relationship</code> (optional)
                </p>
                <button onClick={downloadTemplate}
                  className="text-[10px] font-black uppercase tracking-widest text-brand-red-600 hover:text-primary transition-colors underline underline-offset-2">
                  Download Template CSV
                </button>
              </div>

              {parseError && (
                <p className="text-xs text-rose-600 dark:text-rose-400 bg-rose-500/10 border border-rose-500/20 px-3 py-2">{parseError}</p>
              )}

              <div
                onClick={() => fileRef.current?.click()}
                className="border-2 border-dashed border-border hover:border-primary/50 p-10 text-center cursor-pointer transition-all group"
              >
                <ArrowUpTrayIcon className="w-8 h-8 text-muted-foreground mx-auto mb-3 group-hover:text-primary transition-colors" />
                <p className="text-sm font-black text-foreground uppercase tracking-wider">Click to upload CSV</p>
                <p className="text-xs text-muted-foreground mt-1">Max 200 rows per import</p>
                <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={handleFile} />
              </div>
            </div>
          )}

          {/* Step: Preview */}
          {step === 'preview' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <p className="text-xs font-black text-foreground uppercase tracking-widest">
                  Preview — {rows.length} row{rows.length !== 1 ? 's' : ''}
                </p>
                <button onClick={() => { setStep('upload'); setRows([]); if (fileRef.current) fileRef.current.value = ''; }}
                  className="text-[10px] text-muted-foreground hover:text-foreground underline transition-colors">
                  ← Back
                </button>
              </div>

              <div className="border border-border overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-muted">
                    <tr>
                      {['Name', 'Email', 'Phone', 'Student', 'Relationship'].map(h => (
                        <th key={h} className="text-left px-3 py-2 text-[9px] font-black uppercase tracking-widest text-muted-foreground">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {rows.slice(0, 20).map((row, i) => (
                      <tr key={i} className="hover:bg-white/5">
                        <td className="px-3 py-2 text-foreground font-medium">{row.full_name || <span className="text-rose-600 dark:text-rose-400">Missing</span>}</td>
                        <td className="px-3 py-2 text-muted-foreground">{row.email || <span className="text-rose-600 dark:text-rose-400">Missing</span>}</td>
                        <td className="px-3 py-2 text-muted-foreground">{row.phone || '—'}</td>
                        <td className="px-3 py-2 text-muted-foreground">{row.student_name || '—'}</td>
                        <td className="px-3 py-2 text-muted-foreground">{row.relationship}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {rows.length > 20 && (
                  <p className="text-[10px] text-muted-foreground text-center py-2">…and {rows.length - 20} more rows</p>
                )}
              </div>

              {parseError && (
                <p className="text-xs text-rose-600 dark:text-rose-400 bg-rose-500/10 border border-rose-500/20 px-3 py-2">{parseError}</p>
              )}

              <div className="flex gap-3">
                <button onClick={onClose}
                  className="flex-1 px-4 py-2.5 border border-border text-xs font-black uppercase tracking-widest text-muted-foreground hover:text-foreground transition-all">
                  Cancel
                </button>
                <button onClick={handleImport} disabled={importing}
                  className="flex-1 px-4 py-2.5 bg-primary hover:bg-primary disabled:opacity-50 text-primary-foreground text-xs font-black uppercase tracking-widest transition-all">
                  {importing ? 'Importing…' : `Import ${rows.length} Parent${rows.length !== 1 ? 's' : ''}`}
                </button>
              </div>
            </div>
          )}

          {/* Step: Results */}
          {step === 'results' && summary && (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-3">
                <div className="bg-emerald-500/5 border border-emerald-500/20 p-4 text-center">
                  <p className="text-2xl font-black text-emerald-600 dark:text-emerald-400">{summary.created}</p>
                  <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground mt-1">Created</p>
                </div>
                <div className="bg-amber-500/5 border border-amber-500/20 p-4 text-center">
                  <p className="text-2xl font-black text-amber-600 dark:text-amber-400">{summary.skipped}</p>
                  <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground mt-1">Skipped</p>
                </div>
                <div className="bg-rose-500/5 border border-rose-500/20 p-4 text-center">
                  <p className="text-2xl font-black text-rose-600 dark:text-rose-400">{summary.errors}</p>
                  <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground mt-1">Errors</p>
                </div>
              </div>

              {/* Credentials for created accounts */}
              {results.filter(r => r.status === 'created' && r.password).length > 0 && (
                <div className="space-y-2">
                  <p className="text-[10px] font-black uppercase tracking-widest text-brand-red-600">
                    New Account Credentials — Save These Now
                  </p>
                  <div className="border border-border max-h-48 overflow-y-auto divide-y divide-border">
                    {results.filter(r => r.status === 'created').map((r, i) => (
                      <div key={i} className="px-4 py-2.5 flex items-center justify-between gap-3">
                        <div>
                          <p className="text-xs font-bold text-foreground">{r.email}</p>
                          <p className="text-[11px] text-primary font-mono">{r.password}</p>
                        </div>
                        <CopyButton value={`${r.email} / ${r.password}`} />
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {results.filter(r => r.status === 'error').length > 0 && (
                <div className="space-y-1">
                  <p className="text-[10px] font-black uppercase tracking-widest text-rose-600 dark:text-rose-400">Errors</p>
                  {results.filter(r => r.status === 'error').map((r, i) => (
                    <p key={i} className="text-xs text-rose-600 dark:text-rose-400">{r.email}: {r.message}</p>
                  ))}
                </div>
              )}

              <button onClick={onClose}
                className="w-full px-4 py-2.5 bg-primary hover:bg-primary text-primary-foreground text-xs font-black uppercase tracking-widest transition-all">
                Done
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Main Page ─────────────────────────────────────────────────────────────────
export default function ParentsPage() {
  const { profile, loading: authLoading } = useAuth();
  const [parents, setParents] = useState<Parent[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [schools, setSchools] = useState<string[]>([]);
  const [classes, setClasses] = useState<{ name: string; school_name: string | null }[]>([]);
  const [loading, setLoading] = useState(true);
  const router = useRouter();
  const asked = useSearchParams().get('search') ?? '';
  const [search, setSearch] = useState(asked);
  // Keep refs so `load` always reads the latest values without stale closures
  const searchRef = useRef(asked);
  const schoolFilterRef = useRef('');
  const classFilterRef = useRef('');
  // Debounce search so we don't fire a request on every keystroke
  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  /** Opens this parent's own chat in the Inbox. */
  const openChat = async (parent: Parent) => {
    if (!parent.phone) { alert(`${parent.full_name} has no phone number yet. Add one with Edit.`); return; }
    setOpening(parent.id);
    try {
      const res = await fetch('/api/inbox/conversation', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone_number: parent.phone, contact_name: parent.full_name, portal_user_id: parent.id }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.data?.id) { alert(json.error || 'The chat could not be opened. Try again.'); return; }
      router.push(profile?.role === 'admin'
        ? `/dashboard/office?workspace=inbox&section=chats&conversation=${json.data.id}`
        : `/dashboard/inbox?conversation=${json.data.id}`);
    } catch { alert('The chat could not be opened. Check the internet and try again.'); } finally { setOpening(null); }
  };
  const handleSearchChange = (val: string) => {
    setSearch(val);
    searchRef.current = val;
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    searchTimerRef.current = setTimeout(() => load(), 400);
  };
  // School filter: admin defaults to '' (all); teacher defaults to their school_name
  const [schoolFilter, setSchoolFilter] = useState('');
  const [classFilter, setClassFilter] = useState('');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [editTarget, setEditTarget] = useState<Parent | null>(null);
  const [linkTarget, setLinkTarget] = useState<Parent | null>(null);
  const [unlinking, setUnlinking] = useState<string | null>(null);
  const [toggling, setToggling] = useState<string | null>(null);
  const [listOpen, setListOpen] = useState(false);
  const [showBulkImport, setShowBulkImport] = useState(false);
  const [resetting, setResetting] = useState<string | null>(null);
  // Slide-over drawer for Add / Edit
  const [showSlide, setShowSlide] = useState(false);
  const [slideMode, setSlideMode] = useState<'add' | 'edit'>('add');
  const [slideParent, setSlideParent] = useState<Parent | null>(null);
  const [slidePickerLoading, setSlidePickerLoading] = useState(false);
  // Delete confirmation modal
  const [deleteTarget, setDeleteTarget] = useState<Parent | null>(null);
  const [kind, setKind] = useState('all');
  const [shown, setShown] = useState(30);
  const [resetResult, setResetResult] = useState<{ email: string; password: string } | null>(null);
  const [pickerLoading, setPickerLoading] = useState(false);
  const [pickerLoaded, setPickerLoaded] = useState(false);
  const [cleaning, setCleaning] = useState(false);
  const [cleanResult, setCleanResult] = useState<{ total_cleaned: number; stats: Record<string, number> } | null>(null);

  const isStaff = profile?.role === 'admin' || profile?.role === 'teacher';
  const isAdmin = profile?.role === 'admin';

  // Intentionally empty — teacher school init is handled in the combined mount effect below

  const load = useCallback(async (includePickers = false) => {
    if (!isStaff) return;
    if (!includePickers) setLoading(true); // Don't show list skeleton when only loading picker data
    if (includePickers) setPickerLoading(true);

    try {
      // Read all filter values from refs to avoid stale closures
      const params = new URLSearchParams();
      const currentSearch = searchRef.current;
      const currentSchool = schoolFilterRef.current;
      const currentClass = classFilterRef.current;
      if (currentSearch) params.set('search', currentSearch);
      if (currentSchool) params.set('school', currentSchool);
      if (currentClass) params.set('class', currentClass);
      if (includePickers) params.set('include_picker_data', 'true');

      const parRes = await fetch(`/api/parents/manage?${params.toString()}`, { cache: 'no-store' });
      const parJson = await parRes.json();
      if (!parRes.ok) throw new Error(parJson.error);

      setParents(parJson.data ?? []);
      
      // Update picker data if it was returned
      if (includePickers || parJson.classes) {
        setStudents((parJson.students ?? []) as Student[]);
        setTeachers((parJson.teachers ?? []) as Teacher[]);
        setClasses((parJson.classes ?? []) as { name: string; school_name: string | null }[]);
        setPickerLoaded(true);
      }

      // Handle assigned schools
      if (parJson.assigned_schools && parJson.assigned_schools.length > 0) {
        setSchools(parJson.assigned_schools);
        if (!isAdmin && !schoolFilterRef.current && parJson.assigned_schools[0]) {
          schoolFilterRef.current = parJson.assigned_schools[0];
          setSchoolFilter(parJson.assigned_schools[0]);
        }
      } else if (isStaff && schools.length === 0) {
        // Only fetch public schools once if not provided by the parent API
        const schoolRes = await fetch('/api/schools/public');
        if (schoolRes.ok) {
          const { schools: schoolList } = await schoolRes.json();
          const names = (schoolList ?? []).map((s: any) => s.name).filter(Boolean);
          setSchools(names);
        }
      }
    } catch (err) {
      console.error('Parents load error:', err);
    } finally {
      setLoading(false);
      setPickerLoading(false);
    }
  }, [isStaff, isAdmin, schools.length]); // filter values read from refs to avoid stale closures

  // Helper to ensure picker data is ready before showing modals
  const ensurePickerData = useCallback(async () => {
    if (pickerLoaded) return;
    await load(true);
  }, [pickerLoaded, load]);

  // Open slide-over drawer (lazy-loads picker data if needed)
  const openSlide = useCallback(async (mode: 'add' | 'edit', parent?: Parent) => {
    setSlideMode(mode);
    setSlideParent(parent ?? null);
    setShowSlide(true);
    if (!pickerLoaded) {
      setSlidePickerLoading(true);
      await load(true);
      setSlidePickerLoading(false);
    }
  }, [pickerLoaded, load]);

  // Re-fetch students/teachers/classes for a specific school (used inside the slide-over)
  // NOTE: do NOT set slidePickerLoading here — that unmounts ParentForm and resets all typed data.
  // The form's own schoolChanging state handles the inline "loading students…" indicator.
  const handleSlideSchoolChange = useCallback(async (school: string) => {
    try {
      const params = new URLSearchParams({ include_picker_data: 'true' });
      if (school) params.set('school', school);
      const res = await fetch(`/api/parents/manage?${params.toString()}`);
      const json = await res.json();
      if (res.ok) {
        setStudents(json.students || []);
        setTeachers(json.teachers || []);
        setClasses(json.classes || []);
      }
    } catch { /* silent — form shows its own inline error */ }
  }, []);

  useEffect(() => {
    if (authLoading || !profile) return;

    if (profile.role === 'teacher') {
      // Set school synchronously in the ref before calling load so the API gets the right filter
      const school = profile.school_name ?? '';
      schoolFilterRef.current = school;
      setSchoolFilter(school);
      if (school) setSchools(prev => (prev.length ? prev : [school]));
      load(false);
    } else if (profile.role === 'admin') {
      // Admin: load all parents by default; school dropdown remains available to narrow.
      setLoading(true);
      fetch('/api/schools/public')
        .then(r => r.ok ? r.json() : null)
        .then(j => { if (j?.schools) setSchools(j.schools.map((s: any) => s.name).filter(Boolean)); })
        .catch(() => {});
      schoolFilterRef.current = '';
      setSchoolFilter('');
      load(false);
    }
  }, [authLoading, profile?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleUnlink = async (studentId: string, parentId: string, childName?: string, parentName?: string) => {
    if (!confirm(`Unlink ${childName ?? 'this child'} from ${parentName ?? 'this parent'}?\n\nThis removes the child from the parent's account (both the staff view and the parent's own login). It does not delete the student.`)) return;
    setUnlinking(studentId);
    try {
      const res = await fetch(`/api/parents/manage?student_id=${studentId}&parent_id=${parentId}`, { method: 'DELETE' });
      if (!res.ok) { const j = await res.json(); alert(j.error || 'Failed'); return; }
      load();
    } catch { alert('Failed to unlink'); } finally { setUnlinking(null); }
  };

  const handleToggleActive = async (parent: Parent) => {
    setToggling(parent.id);
    try {
      const res = await fetch('/api/parents/manage', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ parent_id: parent.id, is_active: !parent.is_active }),
      });
      if (!res.ok) { const j = await res.json(); alert(j.error || 'Failed'); return; }
      setParents(prev => prev.map(p => p.id === parent.id ? { ...p, is_active: !p.is_active } : p));
    } catch { alert('Failed'); } finally { setToggling(null); }
  };

  const [deleting, setDeleting] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkDeleting, setBulkDeleting] = useState(false);

  const toggleSelect = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    setSelectedIds(allPicked ? new Set() : new Set(visibleParents.map((p) => p.id)));
  };

  const handleDeleteParent = async (parent: Parent) => {
    setDeleting(parent.id);
    try {
      const res = isAdmin
        ? await fetch(`/api/portal-users/${parent.id}`, { method: 'DELETE' })
        : await fetch(`/api/portal-users/${parent.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ is_deleted: true, is_active: false }) });
      if (!res.ok) { const j = await res.json(); alert(j.error || 'Failed to delete'); return; }
      setParents(prev => prev.filter(p => p.id !== parent.id));
      setSelectedIds(prev => { const n = new Set(prev); n.delete(parent.id); return n; });
    } catch { alert('Failed to delete'); } finally { setDeleting(null); }
  };

  const handleCleanup = async () => {
    setCleaning(true);
    setCleanResult(null);
    try {
      const res = await fetch('/api/parents/cleanup', { method: 'POST' });
      const json = await res.json();
      if (!res.ok) { alert(json.error || 'Cleanup failed'); return; }
      setCleanResult(json);
      if (json.total_cleaned > 0) load();
    } catch { alert('Cleanup failed'); } finally { setCleaning(false); }
  };

  const handleBulkDelete = async () => {
    // Only people on the screen: nobody hidden by a filter is ever deleted.
    const ids = pickedParents.map((p) => p.id);
    if (ids.length === 0) return;
    if (!confirm(`Permanently delete ${ids.length} parent account${ids.length !== 1 ? 's' : ''}? This cannot be undone.`)) return;
    setBulkDeleting(true);
    try {
      const res = await fetch('/api/portal-users', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids }),
      });
      if (!res.ok) { const j = await res.json(); alert(j.error || 'Bulk delete failed'); return; }
      setParents(prev => prev.filter(p => !selectedIds.has(p.id)));
      setSelectedIds(new Set());
    } catch { alert('Bulk delete failed'); } finally { setBulkDeleting(false); }
  };

  const handleResetPassword = async (parent: Parent) => {
    if (!confirm(`Reset password for ${parent.full_name}? A new temporary password will be generated.`)) return;
    setResetting(parent.id);
    try {
      const res = await fetch('/api/parents/manage', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ parent_id: parent.id, reset_password: true }),
      });
      const j = await res.json();
      if (!res.ok) { alert(j.error || 'Failed to reset password'); return; }
      setResetResult({ email: parent.email, password: j.new_password });
    } catch { alert('Failed to reset password'); } finally { setResetting(null); }
  };

  const NEEDS: Record<string, (p: Parent) => boolean> = {
    nochild: (p) => p.children.length === 0,
    nologin: (p) => p.children.some((c: any) => !c.user_id),
    off: (p) => !p.is_active,
  };
  const visibleParents = kind === 'all' ? parents : parents.filter(NEEDS[kind]);
  const pickedParents = visibleParents.filter((p) => selectedIds.has(p.id));
  const allPicked = visibleParents.length > 0 && pickedParents.length === visibleParents.length;
  const pickSchool = (value: string) => {
    schoolFilterRef.current = value; classFilterRef.current = '';
    setSchoolFilter(value); setClassFilter(''); setPickerLoaded(false); void load(true);
  };
  const pickClass = (value: string) => { classFilterRef.current = value; setClassFilter(value); void load(); };
  const listPeople = (): ListStudent[] => (pickedParents.length ? pickedParents : visibleParents).map((p) => ({
    id: p.id, full_name: p.full_name, kind: 'Parent', email: p.email || null, contact: p.phone || p.email || null,
    school_name: [...new Set(p.children.map((c) => c.school_name).filter(Boolean))].join(', ') || null,
    family: p.children.map((c) => c.full_name).join(', ') || 'No child joined', status: p.is_active ? 'Active' : 'Switched off',
  }));

  if (authLoading) return null;

  if (!isStaff) {
    return (
      <div className="flex items-center justify-center h-64">
        <p className="text-muted-foreground text-sm">Access restricted to admin and teacher accounts.</p>
      </div>
    );
  }

  return (
    <div className="space-y-5 mobile-page-root">
      <PeopleTabs />
      {listOpen && (
        <ClassListMaker
          people={listPeople()}
          start={{ title: 'Parents', columns: ['name', 'contact', 'login', 'family', 'school'], sort: 'screen', group: 'none' }}
          session={schoolFilter}
          onClose={() => setListOpen(false)}
        />
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Parents</h1>
          <p className="text-sm text-muted-foreground">Tap a name to see the children, reach the parent, or change something.</p>
        </div>
        <div className="flex gap-2">
          {isAdmin && <button type="button" onClick={() => setShowBulkImport(true)} className={PLAIN_BUTTON}>Add many</button>}
          <button type="button" onClick={() => openSlide('add')} className={MAIN_BUTTON}>Add a parent</button>
        </div>
      </div>

      <PeopleTools
        search={search} onSearch={handleSearchChange} hint="Parent’s name or email…"
        kinds={Object.fromEntries(Object.entries(NEEDS).map(([key, is]) => [key, parents.filter(is).length]))}
        labels={{ nochild: 'No child joined', nologin: 'Child has no login', off: 'Switched off' }}
        kind={kind} total={parents.length} onKind={(value) => { setKind(kind === value ? 'all' : value); setShown(30); }}
        filters={[
          { key: 'school', label: 'School', value: schoolFilter || 'all', choices: [...new Set([...schools, ...(schoolFilter ? [schoolFilter] : [])])].map((value) => ({ value, label: value })), onChange: (value) => pickSchool(value === 'all' ? '' : value) },
          ...(schoolFilter ? [{ key: 'class', label: 'Class', value: classFilter || 'all', choices: [...new Set(classes.filter((c) => c.school_name?.toLowerCase() === schoolFilter.toLowerCase()).map((c) => c.name))].map((value) => ({ value, label: value })), onChange: (value: string) => pickClass(value === 'all' ? '' : value) }] : []),
        ]}
        onClear={() => { setKind('all'); setSearch(''); searchRef.current = ''; if (searchTimerRef.current) clearTimeout(searchTimerRef.current); pickSchool(isAdmin ? '' : profile?.school_name ?? ''); }}
        onPrint={() => setListOpen(true)} printing={pickedParents.length ? `Print ${pickedParents.length} picked` : 'Print a list'}
        count={visibleParents.length} onRefresh={() => void load()} busy={loading}
        more={(
          <details className="border-t border-border pt-1">
            <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold text-foreground">More for parents</summary>
            <div className="flex flex-wrap gap-2">
              <Link href="/dashboard/card-studio?type=parent" className={PLAIN_BUTTON}>Parent cards</Link>
              <Link href="/dashboard/parent-feedback" className={PLAIN_BUTTON}>What parents wrote</Link>
              {isAdmin && <Link href="/dashboard/parent-claims" className={PLAIN_BUTTON}>Parents who asked to join a child</Link>}
              {isAdmin && <button type="button" onClick={handleCleanup} disabled={cleaning} className={PLAIN_BUTTON}>{cleaning ? 'Tidying…' : 'Tidy old links'}</button>}
            </div>
          </details>
        )}
      />

      {cleanResult && (
        <p role="status" className="flex flex-wrap items-center gap-x-4 rounded-xl border border-border bg-card px-3 text-sm text-foreground">
          <span className="py-3">
            {cleanResult.total_cleaned > 0
              ? `Put right: ${[
                [cleanResult.stats.soft_deleted_parents_purged, 'deleted accounts removed'],
                [cleanResult.stats.orphaned_student_parent_emails_cleared, 'old parent emails cleared from learners'],
                [cleanResult.stats.orphaned_links_deleted, 'broken family links removed'],
                [cleanResult.stats.stale_lead_parent_refs_cleared, 'old form links cleared'],
              ].filter(([n]) => n).map(([n, words]) => `${n} ${words}`).join(', ')}.`
              : 'Nothing to tidy.'}
          </span>
          <button type="button" onClick={() => setCleanResult(null)} className="min-h-11 font-semibold text-primary hover:underline">Close</button>
        </p>
      )}

      {isAdmin && pickedParents.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-primary/30 bg-primary/5 px-3 py-1 text-sm font-semibold text-foreground">
          <span>{pickedParents.length} picked</span>
          <button type="button" onClick={() => setSelectedIds(new Set())} className="min-h-11 text-primary hover:underline">Clear</button>
          <button type="button" onClick={handleBulkDelete} disabled={bulkDeleting} className="ml-auto min-h-11 text-rose-700 hover:underline disabled:opacity-50 dark:text-rose-300">{bulkDeleting ? 'Deleting…' : 'Delete these accounts'}</button>
        </div>
      )}

      <section aria-label="Parents" className="overflow-hidden rounded-2xl border border-border bg-card">
        <div className="flex min-h-12 flex-wrap items-center gap-3 border-b border-border bg-muted/40 px-3 text-sm font-semibold text-foreground sm:px-4">
          {isAdmin && visibleParents.length > 0 && (
            <label className="flex min-h-11 cursor-pointer items-center gap-3">
              <input type="checkbox" className="h-5 w-5 accent-primary" checked={allPicked} onChange={toggleSelectAll} />
              Pick all {visibleParents.length}
            </label>
          )}
          <span className="ml-auto font-normal text-muted-foreground">{visibleParents.length} of {parents.length}</span>
        </div>
        {!visibleParents.length ? <p className="px-4 py-12 text-center text-sm text-muted-foreground">{loading ? 'Loading…' : parents.length || search || schoolFilter ? 'Nobody matches. Try fewer letters, or clear the filters.' : 'No parents yet. Use Add a parent.'}</p> : (
          <ul className="divide-y divide-border">
            {visibleParents.slice(0, shown).map((parent) => {
              const open = expanded === parent.id;
              return (
                <li key={parent.id} className="px-3 py-2.5 sm:px-4">
                  <div className="flex items-start gap-3">
                    {isAdmin && <input type="checkbox" className="mt-2 h-5 w-5 shrink-0 accent-primary" aria-label={`Pick ${parent.full_name}`} checked={selectedIds.has(parent.id)} onChange={() => toggleSelect(parent.id)} />}
                    <button type="button" aria-expanded={open} onClick={() => setExpanded(open ? null : parent.id)} className="min-h-11 min-w-0 flex-1 text-left">
                      <span className="block break-words font-bold text-foreground">{parent.full_name}</span>
                      <span className="block break-words text-sm text-muted-foreground">{parent.phone || parent.email}</span>
                      <span className={`block break-words text-sm ${parent.children.length ? 'text-foreground' : 'text-amber-900 dark:text-amber-300'}`}>{parent.children.length ? `Children: ${parent.children.map((c) => c.full_name).join(', ')}` : 'No child joined'}</span>
                      {!parent.is_active && <span className="block text-sm text-rose-700 dark:text-rose-300">Switched off</span>}
                    </button>
                  </div>
                  {open && (
                    <div className="mt-3 space-y-4 rounded-xl border border-border bg-background p-3 sm:ml-8 sm:p-4">
                      <p className="break-words text-sm text-foreground">{parent.email}</p>
                      <ul className="space-y-2">
                        {parent.children.map((child) => (
                          <li key={child.id} className="flex items-center gap-3 rounded-xl border border-border bg-card px-3 py-2">
                            <span className="min-w-0 flex-1 text-sm">
                              <span className="block break-words font-semibold text-foreground">{child.full_name}</span>
                              <span className="block break-words text-muted-foreground">{[child.school_name, (child as any).current_class || (child as any).grade_level || (child as any).section].filter(Boolean).join(' · ') || 'No school or class yet'}</span>
                              {!(child as any).user_id && <span className="block text-amber-900 dark:text-amber-300">No login yet</span>}
                              {child.status && child.status !== 'approved' && <span className="block text-muted-foreground">{child.status === 'pending' ? 'Waiting for approval' : child.status}</span>}
                            </span>
                            <button type="button" onClick={() => handleUnlink(child.id, parent.id, child.full_name, parent.full_name)} disabled={unlinking === child.id} aria-label={`Remove ${child.full_name} from this parent`} className="min-h-11 shrink-0 px-2 text-sm font-semibold text-rose-700 hover:underline disabled:opacity-50 dark:text-rose-300">Remove</button>
                          </li>
                        ))}
                      </ul>
                      <div className="flex flex-wrap gap-2">
                        <button type="button" onClick={async () => { await ensurePickerData(); setLinkTarget(parent); }} className={parent.children.length ? PLAIN_BUTTON : MAIN_BUTTON}>Join a child</button>
                        <button type="button" onClick={() => openChat(parent)} disabled={opening === parent.id} className={PLAIN_BUTTON}>{opening === parent.id ? 'Opening…' : 'Message'}</button>
                        <button type="button" onClick={() => openSlide('edit', parent)} className={PLAIN_BUTTON}>Edit</button>
                        <button type="button" onClick={() => handleResetPassword(parent)} disabled={resetting === parent.id} className={PLAIN_BUTTON}>{resetting === parent.id ? 'Making it…' : 'New password'}</button>
                        <Link href={`/dashboard/card-studio?mode=issuance&type=parent&q=${encodeURIComponent(parent.full_name || parent.email || '')}`} className={PLAIN_BUTTON}>Card</Link>
                        <button type="button" onClick={() => handleToggleActive(parent)} disabled={toggling === parent.id} className={PLAIN_BUTTON}>{parent.is_active ? 'Switch off' : 'Switch on'}</button>
                        <button type="button" onClick={() => setDeleteTarget(parent)} disabled={deleting === parent.id} className={`${PLAIN_BUTTON} text-rose-700 dark:text-rose-300`}>Delete</button>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {visibleParents.length > shown && <button type="button" onClick={() => setShown((n) => n + 30)} className="min-h-12 w-full border-t border-border text-sm font-semibold text-primary hover:bg-muted">Show more, {visibleParents.length - shown} left</button>}
      </section>

      {/* Modals */}

      {linkTarget && (
        <LinkStudentModal
          parent={linkTarget}
          students={students}
          teachers={teachers}
          schools={schools}
          officialClasses={classes}
          defaultSchool={!isAdmin ? (schoolFilter || profile?.school_name || '') : (linkTarget?.children[0]?.school_name ?? schoolFilter)}
          onClose={() => setLinkTarget(null)}
          onSaved={load}
        />
      )}
      {showBulkImport && (
        <BulkImportModal
          onClose={() => setShowBulkImport(false)}
          onDone={load}
        />
      )}
      {resetResult && (
        <div className="mobile-native-dialog fixed inset-0 z-50 flex items-center justify-center p-4 bg-foreground/35 backdrop-blur-sm">
          <div role="dialog" aria-modal="true" className="w-full max-w-sm bg-card border border-border shadow-2xl">
            <div className="flex items-center justify-between px-6 py-4 border-b border-border">
              <div className="flex items-center gap-2">
                <KeyIcon className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                <h2 className="text-sm font-black uppercase tracking-widest text-foreground">Password Reset</h2>
              </div>
              <button onClick={() => setResetResult(null)} className="text-muted-foreground hover:text-foreground">
                <XMarkIcon className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <p className="text-xs text-muted-foreground">Share these new credentials with the parent. They should change their password on next login.</p>
              <div className="bg-background border border-border p-4">
                <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground mb-2">Email</p>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-sm font-bold text-foreground font-mono break-all">{resetResult.email}</span>
                  <CopyButton value={resetResult.email} />
                </div>
              </div>
              <div className="bg-background border border-amber-500/30 p-4">
                <p className="text-[10px] font-black uppercase tracking-widest text-amber-600 dark:text-amber-400 mb-2 flex items-center gap-1">
                  <KeyIcon className="w-3 h-3" /> New Temporary Password
                </p>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-sm font-bold text-amber-700 dark:text-amber-300 font-mono tracking-wider">{resetResult.password}</span>
                  <CopyButton value={resetResult.password} />
                </div>
              </div>
              <button onClick={() => setResetResult(null)}
                className="w-full px-4 py-2.5 bg-primary hover:bg-primary text-primary-foreground text-xs font-black uppercase tracking-widest transition-all">
                Done
              </button>
            </div>
          </div>
        </div>
      )}
      {/* ── Slide-over drawer: Add / Edit parent ─────────────────────────── */}
      {showSlide && (
        <>
          {/* Backdrop */}
          <div
            className="fixed inset-0 z-40 bg-foreground/35 backdrop-blur-sm"
            onClick={() => setShowSlide(false)}
          />
          {/* Panel */}
          <div className="fixed inset-x-0 bottom-0 z-50 max-h-[92vh] w-full bg-background border-t border-border shadow-2xl flex flex-col overflow-hidden rounded-t-3xl sm:inset-y-0 sm:left-auto sm:right-0 sm:max-h-none sm:max-w-2xl sm:border-l sm:border-t-0 sm:rounded-none">
            {/* Header */}
            <div className="flex items-start sm:items-center justify-between gap-3 px-4 sm:px-6 py-4 border-b border-border bg-card flex-shrink-0">
              <div className="flex items-center gap-3">
                <div className={`w-8 h-8 rounded-sm flex items-center justify-center ${slideMode === 'add' ? 'bg-primary/20' : 'bg-primary/20'}`}>
                  {slideMode === 'add'
                    ? <PlusIcon className="w-4 h-4 text-primary" />
                    : <PencilSquareIcon className="w-4 h-4 text-primary" />}
                </div>
                <div>
                  <h2 className="text-xs sm:text-sm font-black text-foreground uppercase tracking-widest">
                    {slideMode === 'add' ? 'Add Parent Account' : `Edit: ${slideParent?.full_name}`}
                  </h2>
                  <p className="text-[10px] text-muted-foreground mt-0.5">
                    {slideMode === 'add'
                      ? 'Create a new parent account and link to students.'
                      : 'Update profile, school links, and student connections.'}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowSlide(false)}
                className="p-2 hover:bg-muted text-muted-foreground hover:text-foreground transition-all"
              >
                <XMarkIcon className="w-5 h-5" />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-6">
              {slidePickerLoading ? (
                <div className="flex flex-col items-center justify-center h-48 gap-3">
                  <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin" />
                  <p className="text-xs text-muted-foreground font-black uppercase tracking-widest animate-pulse">
                    Loading form data…
                  </p>
                </div>
              ) : (
                <ParentForm
                  initialData={slideMode === 'edit' ? slideParent : undefined}
                  students={students}
                  teachers={teachers}
                  schools={schools}
                  officialClasses={classes}
                  defaultSchool={
                    slideMode === 'edit'
                      ? (slideParent?.children[0]?.school_name || (profile?.role === 'teacher' ? profile?.school_name ?? '' : ''))
                      : (profile?.role === 'teacher' ? profile?.school_name ?? '' : '')
                  }
                  onSchoolChange={handleSlideSchoolChange}
                  onCancel={() => setShowSlide(false)}
                  onSaved={() => { setShowSlide(false); load(); }}
                />
              )}
            </div>
          </div>
        </>
      )}

      {/* ── Delete confirmation modal ─────────────────────────────────────── */}
      {deleteTarget && (
        <div className="mobile-native-dialog fixed inset-0 z-50 flex items-center justify-center p-4 bg-foreground/35 backdrop-blur-sm">
          <div role="dialog" aria-modal="true" className="w-full max-w-md bg-card border border-rose-500/40 shadow-2xl overflow-hidden">
            {/* Top accent strip */}
            <div className="h-1 w-full bg-gradient-to-r from-rose-600 to-rose-400" />
            <div className="p-6 space-y-5">
              <div className="flex items-start gap-4">
                <div className="w-11 h-11 bg-rose-500/10 border border-rose-500/30 flex items-center justify-center flex-shrink-0">
                  <TrashIcon className="w-5 h-5 text-rose-600 dark:text-rose-400" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-foreground uppercase tracking-widest">Delete Parent Account</h3>
                  <p className="text-xs text-muted-foreground mt-2 leading-relaxed">
                    You are about to permanently delete{' '}
                    <span className="text-foreground font-bold">{deleteTarget.full_name}</span>&apos;s account.
                    {deleteTarget.children.length > 0 && (
                      <> This will also unlink {deleteTarget.children.length} linked {deleteTarget.children.length === 1 ? 'child' : 'children'}.</>
                    )}{' '}
                    <span className="text-rose-600 dark:text-rose-400 font-bold">This action cannot be undone.</span>
                  </p>
                  {/* Child list */}
                  {deleteTarget.children.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-1">
                      {deleteTarget.children.map(c => (
                        <span key={c.id} className="text-[9px] px-2 py-0.5 bg-rose-500/10 border border-rose-500/20 text-rose-700 dark:text-rose-300 font-bold">
                          {c.full_name}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
              <div className="flex gap-3 pt-1">
                <button
                  onClick={() => setDeleteTarget(null)}
                  className="flex-1 px-4 py-2.5 border border-border text-xs font-black uppercase tracking-widest text-muted-foreground hover:text-foreground hover:border-foreground/30 transition-all"
                >
                  Cancel
                </button>
                <button
                  onClick={async () => {
                    await handleDeleteParent(deleteTarget);
                    setDeleteTarget(null);
                  }}
                  disabled={deleting === deleteTarget.id}
                  className="flex-1 px-4 py-2.5 bg-destructive hover:bg-destructive/90 disabled:opacity-50 text-destructive-foreground text-xs font-black uppercase tracking-widest transition-all flex items-center justify-center gap-2"
                >
                  {deleting === deleteTarget.id
                    ? <><span className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin" /> Deleting…</>
                    : <><TrashIcon className="w-3.5 h-3.5" /> Delete Permanently</>}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
