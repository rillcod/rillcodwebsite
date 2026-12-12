'use client';

import { useState } from 'react';

export interface IssuedCredentialItem {
  studentId: string;
  fullName: string;
  email: string;
  password: string;
  grade?: string | null;
}

interface IssuedCredentialsCardProps {
  credentials: IssuedCredentialItem[];
  onPrint: (items: IssuedCredentialItem[]) => void;
  onDismiss: () => void;
}

export function IssuedCredentialsCard({
  credentials,
  onPrint,
  onDismiss,
}: IssuedCredentialsCardProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  if (credentials.length === 0) return null;

  const copyAll = () => {
    const text = credentials
      .map(
        (c, idx) =>
          `${idx + 1}. ${c.fullName}${c.grade ? ` (${c.grade})` : ''}\n   Email: ${c.email}\n   Password: ${c.password}`,
      )
      .join('\n\n');
    void navigator.clipboard?.writeText(text);
    setCopiedId('__all__');
    window.setTimeout(() => setCopiedId((prev) => (prev === '__all__' ? null : prev)), 2500);
  };

  const copySingle = (c: IssuedCredentialItem) => {
    void navigator.clipboard?.writeText(`${c.fullName}\nEmail: ${c.email}\nPassword: ${c.password}`);
    setCopiedId(c.studentId);
    window.setTimeout(() => setCopiedId((prev) => (prev === c.studentId ? null : prev)), 2000);
  };

  return (
    <div className="rounded-2xl border border-indigo-500/35 bg-indigo-500/[0.06] p-3.5 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-black text-indigo-900 dark:text-indigo-200">
            Auto-Generated Student Logins Ready ({credentials.length})
          </p>
          <p className="text-[11px] text-muted-foreground">
            Synced to student accounts and Credentials Vault. Share or print before dismissing.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={copyAll}
            className="rounded-lg border border-indigo-500/40 bg-card px-2.5 py-1.5 text-[10px] font-black uppercase text-indigo-700 dark:text-indigo-300 hover:bg-indigo-500/10 transition-colors"
          >
            {copiedId === '__all__' ? '✓ Copied All' : 'Copy All Logins'}
          </button>
          <button
            type="button"
            onClick={() => onPrint(credentials)}
            className="rounded-lg bg-indigo-700 px-3 py-1.5 text-[10px] font-black uppercase text-white hover:bg-indigo-800 transition-colors"
          >
            Print Login Slips (A4)
          </button>
          <button
            type="button"
            onClick={onDismiss}
            className="rounded-lg border border-border bg-card px-2.5 py-1.5 text-[10px] font-bold text-muted-foreground hover:text-foreground transition-colors"
          >
            Dismiss
          </button>
        </div>
      </div>
      <div className="max-h-44 overflow-y-auto rounded-xl border border-border bg-card divide-y divide-border text-xs">
        {credentials.map((c) => (
          <div key={c.studentId} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
            <div className="min-w-0">
              <span className="font-bold text-foreground">{c.fullName}</span>
              {c.grade ? <span className="ml-1.5 text-[10px] font-black text-muted-foreground">· {c.grade}</span> : null}
              <p className="font-mono text-[11px] text-muted-foreground break-all">{c.email}</p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="rounded-md border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 font-mono text-xs font-black text-emerald-700 dark:text-emerald-300">
                {c.password}
              </span>
              <button
                type="button"
                onClick={() => copySingle(c)}
                className="rounded border border-border px-2 py-0.5 text-[10px] font-bold text-muted-foreground hover:text-foreground transition-colors"
              >
                {copiedId === c.studentId ? '✓ Copied' : 'Copy'}
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
