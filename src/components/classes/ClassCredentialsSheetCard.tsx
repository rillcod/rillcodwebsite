'use client';

import { ClipboardIcon, CloudArrowDownIcon, PrinterIcon } from '@/lib/icons';

export interface ClassCredRow {
  id: string;
  full_name: string;
  grade?: string | null;
  email?: string | null;
  temp_password?: string | null;
}

interface ClassCredentialsSheetCardProps {
  rows: ClassCredRow[];
  loading: boolean;
  busy: boolean;
  notice: string | null;
  includeRc: boolean;
  onToggleIncludeRc: (checked: boolean) => void;
  getRcCode: (studentId: string) => string;
  onDownloadPdf: () => void;
  onPrint: () => void;
  onCopy: () => void;
  onSyncAllLogins: () => void;
  onFixLegacyEmails: () => void;
  onGenerateMissingPasswords: () => void;
  onClose: () => void;
}

export function ClassCredentialsSheetCard({
  rows,
  loading,
  busy,
  notice,
  includeRc,
  onToggleIncludeRc,
  getRcCode,
  onDownloadPdf,
  onPrint,
  onCopy,
  onSyncAllLogins,
  onFixLegacyEmails,
  onGenerateMissingPasswords,
  onClose,
}: ClassCredentialsSheetCardProps) {
  const legacyCount = rows.filter((s) =>
    String(s.email || '').toLowerCase().endsWith('@student.rillcod.com'),
  ).length;
  const missingPwCount = rows.filter((s) => !s.temp_password).length;

  return (
    <div className="rounded-2xl border border-primary/30 bg-card p-3.5 sm:p-4 space-y-3 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-black text-foreground">
            Student Username &amp; Password List{includeRc ? ' (+ RC)' : ''}
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            Straight printable list for every active student in this class — RC number is optional so parent result-check keys stay protected.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <label className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-background px-3 py-1.5 text-xs font-bold text-foreground hover:bg-muted">
            <input
              type="checkbox"
              checked={includeRc}
              onChange={(e) => onToggleIncludeRc(e.target.checked)}
              className="h-4 w-4 accent-primary"
            />
            Include RC
          </label>
          <button
            type="button"
            disabled={loading || busy || rows.length === 0}
            onClick={onDownloadPdf}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-primary px-3.5 py-1.5 text-xs font-black text-primary-foreground hover:opacity-90 disabled:opacity-40"
          >
            <CloudArrowDownIcon className="h-3.5 w-3.5" />
            Download PDF ({rows.length})
          </button>
          <button
            type="button"
            disabled={loading || rows.length === 0}
            onClick={onPrint}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 py-1.5 text-xs font-black text-white hover:bg-emerald-800 disabled:opacity-40"
          >
            <PrinterIcon className="h-3.5 w-3.5" />
            Print List
          </button>
          <button
            type="button"
            disabled={loading || rows.length === 0}
            onClick={onCopy}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-border bg-background px-3 py-1.5 text-xs font-bold text-foreground hover:bg-muted disabled:opacity-40"
          >
            <ClipboardIcon className="h-3.5 w-3.5" />
            Copy List
          </button>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-9 items-center rounded-xl border border-border bg-background px-2.5 py-1.5 text-xs font-bold text-muted-foreground hover:text-foreground"
          >
            Close
          </button>
        </div>
      </div>

      {rows.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-primary/25 bg-primary/5 px-3 py-2 text-xs">
          <button
            type="button"
            disabled={busy}
            onClick={onSyncAllLogins}
            title="Sync current session placement, retire stale exam allocations, and push shown passwords directly into Auth so students log in without resets"
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 px-3 py-1.5 text-[11px] font-black text-white disabled:opacity-50"
          >
            {busy ? 'Syncing Class Access…' : 'Sync All Logins & Current Exam Access'}
          </button>
          {legacyCount > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={onFixLegacyEmails}
              className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-[11px] font-black text-primary-foreground hover:opacity-90 disabled:opacity-50"
            >
              {busy ? 'Updating…' : `Fix ${legacyCount} @student.rillcod.com email${legacyCount === 1 ? '' : 's'}`}
            </button>
          )}
          {missingPwCount > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={onGenerateMissingPasswords}
              className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-emerald-600/40 bg-emerald-500/10 px-3 py-1.5 text-[11px] font-black text-emerald-800 dark:text-emerald-200 hover:bg-emerald-500/20 disabled:opacity-50"
            >
              {busy ? 'Generating…' : `Generate password for ${missingPwCount} missing`}
            </button>
          )}
        </div>
      )}

      {notice && (
        <p className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs font-bold text-emerald-800 dark:text-emerald-200">
          {notice}
        </p>
      )}

      {loading ? (
        <div className="py-6 text-center text-xs text-muted-foreground">Loading student usernames &amp; passwords…</div>
      ) : rows.length === 0 ? (
        <div className="py-6 text-center text-xs text-muted-foreground">No active students in this class yet.</div>
      ) : (
        <div className="max-h-80 overflow-auto rounded-xl border border-border bg-background">
          <table className="w-full min-w-[560px] text-left text-xs">
            <thead className="sticky top-0 bg-muted/80 backdrop-blur text-[10px] font-black uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="px-3 py-2 w-8 text-center">#</th>
                <th className="px-3 py-2">Student</th>
                <th className="px-3 py-2">Username (Email)</th>
                <th className="px-3 py-2">Password</th>
                {includeRc && <th className="px-3 py-2">Result RC</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {rows.map((s, idx) => {
                const rc = includeRc ? getRcCode(s.id) : '';
                return (
                  <tr key={`cred-${s.id}`} className="hover:bg-muted/30">
                    <td className="px-3 py-2 text-center font-semibold text-muted-foreground">{idx + 1}</td>
                    <td className="px-3 py-2">
                      <p className="font-bold text-foreground">{s.full_name}</p>
                      {s.grade && <p className="text-[10px] text-muted-foreground">{s.grade}</p>}
                    </td>
                    <td className="px-3 py-2 font-mono text-[11px] text-foreground select-all">{s.email || '—'}</td>
                    <td className="px-3 py-2 font-mono text-[11px] font-bold text-emerald-700 dark:text-emerald-300 select-all">
                      {s.temp_password || <span className="font-sans font-normal text-muted-foreground">Not archived</span>}
                    </td>
                    {includeRc && <td className="px-3 py-2 font-mono text-[11px] font-black text-primary select-all">{rc}</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
