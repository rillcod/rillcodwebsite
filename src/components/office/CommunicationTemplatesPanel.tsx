'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { MAIN_BUTTON, PLAIN_BUTTON } from '@/components/people/PeopleList';
import { useOfficeOptional } from './OfficeContext';

type Version = {
  id: string;
  version_number: number;
  subject: string | null;
  body: string;
  change_note: string | null;
  test_status: 'untested' | 'passed' | 'failed';
  test_notes: string | null;
  created_at: string;
  createdByName?: string | null;
};
type DeliverySummary = {
  sent: number;
  failed: number;
  suppressed: number;
  lastStatus: string | null;
  lastAt: string | null;
  lastError: string | null;
};
type Template = {
  id: string;
  template_key: string;
  name: string;
  description: string | null;
  category: string;
  channel: string;
  status: 'draft' | 'approved' | 'retired';
  required_variables: string[];
  current_version_id: string | null;
  createdByName?: string | null;
  approvedByName?: string | null;
  delivery?: DeliverySummary;
  currentVersion: Version | null;
  versions: Version[];
};

const EMPTY = {
  templateId: '',
  templateKey: '',
  name: '',
  description: '',
  category: 'operations',
  channel: 'email',
  subject: '',
  body: '',
  changeNote: '',
};

type Props = { embedded?: boolean };

export function CommunicationTemplatesPanel({ embedded = false }: Props) {
  const office = useOfficeOptional();
  const notify = office?.notifyOfficeChange;
  const [templates, setTemplates] = useState<Template[]>([]);
  const [pendingRecovery, setPendingRecovery] = useState(0);
  const [recoveryHref, setRecoveryHref] = useState('/dashboard/office?workspace=settings&section=health');
  const [form, setForm] = useState(EMPTY);
  const [writing, setWriting] = useState(false);
  const formBox = useRef<HTMLElement>(null);
  useEffect(() => {
    if (writing) formBox.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, [writing, form.templateId]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | Template['status']>('all');
  const [preview, setPreview] = useState<{ subject?: string | null; body?: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch('/api/admin/communication-templates', { cache: 'no-store' });
      const json = await response.json();
      if (!response.ok) throw new Error(json.error || 'Unable to load templates.');
      setTemplates(json.templates ?? []);
      setPendingRecovery(Number(json.pendingRecovery || 0));
      setRecoveryHref(json.recoveryHref || '/dashboard/office?workspace=settings&section=health');
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Unable to load templates.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function request(payload: Record<string, unknown>, key: string) {
    setSaving(key);
    setError('');
    setMessage('');
    try {
      const response = await fetch('/api/admin/communication-templates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await response.json();
      if (!response.ok) throw new Error(json.error || 'Template action failed.');
      setMessage(payload.action === 'test' ? 'This is how it will look.' : payload.action === 'approve' ? 'Saved. Messages now use these words.' : 'Saved.');
      if (payload.action === 'test') setPreview(json.rendered ?? null);
      await load();
      notify?.('settings');
      return true;
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : 'Template action failed.');
      return false;
    } finally {
      setSaving('');
    }
  }

  async function saveVersion() {
    const action = form.templateId ? 'new_version' : 'create';
    const ok = await request({ action, ...form }, 'editor');
    if (ok) { setForm(EMPTY); setWriting(false); }
  }

  function closeForm() {
    if (form.body.trim() && !confirm('Close this and lose what you wrote?')) return;
    setForm(EMPTY);
    setWriting(false);
  }

  function edit(template: Template) {
    if (writing && form.templateId !== template.id && form.body.trim() && !confirm('Leave the message you are writing?')) return;
    setWriting(true);
    const latest = template.versions[0] || template.currentVersion;
    setForm({
      templateId: template.id,
      templateKey: template.template_key,
      name: template.name,
      description: template.description || '',
      category: template.category,
      channel: template.channel,
      subject: latest?.subject || '',
      body: latest?.body || '',
      changeNote: '',
    });
    setPreview(null);
  }

  const visibleTemplates = useMemo(() => {
    const query = search.trim().toLowerCase();
    return templates.filter((template) => {
      if (statusFilter !== 'all' && template.status !== statusFilter) return false;
      if (!query) return true;
      return `${template.name} ${template.template_key} ${template.description ?? ''} ${template.category} ${template.channel}`
        .toLowerCase().includes(query);
    });
  }, [templates, search, statusFilter]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {!embedded && <h1 className="text-xl font-bold text-foreground">Wording of messages</h1>}
        <p className="text-sm text-muted-foreground">The words of the messages the system sends.</p>
        <button type="button" onClick={() => { if (!writing) setForm(EMPTY); setWriting(true); }} className={MAIN_BUTTON}>New wording</button>
      </div>

      {error ? (
        <p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-600 dark:text-rose-400">
          {error}
        </p>
      ) : null}
      {message ? (
        <p className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm text-emerald-600 dark:text-emerald-400">{message}</p>
      ) : null}
      {preview ? (
        <section className="rounded-2xl border border-primary/30 bg-primary/5 p-5" aria-live="polite">
          <div className="flex items-start justify-between gap-3">
            <div>
              {/* Rendered test preview */}
              <h2 className="font-bold">How it will look</h2>
              <p className="mt-1 text-xs text-muted-foreground">With made-up names. If it reads well, press “Use these words”.</p>
            </div>
            <button type="button" onClick={() => setPreview(null)} className="min-h-10 text-xs font-bold text-muted-foreground">Close</button>
          </div>
          {preview.subject ? <p className="mt-4 rounded-xl bg-background p-3 text-sm font-bold">{preview.subject}</p> : null}
          <pre className="mt-3 max-h-72 overflow-auto whitespace-pre-wrap rounded-xl border border-border bg-background p-4 font-sans text-sm leading-relaxed text-foreground">{preview.body}</pre>
        </section>
      ) : null}

      {pendingRecovery > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-500/40 bg-rose-500/10 p-4 text-sm text-foreground">
          <p>{pendingRecovery} {pendingRecovery === 1 ? 'message' : 'messages'} did not go out.</p>
          <Link href={recoveryHref} className={PLAIN_BUTTON}>Put them right</Link>
        </div>
      )}

      {writing && (
      <section ref={formBox} className="scroll-mt-20 rounded-2xl border border-border bg-card p-4 sm:p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-bold">{form.templateId ? `Change: ${form.name}` : 'New wording'}</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              The system fills in words like {'{{customer_name}}'}. Keep them as they are.
            </p>
          </div>
          <button type="button" onClick={closeForm} className="min-h-11 touch-manipulation text-xs font-bold text-muted-foreground">
              Close
            </button>
        </div>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <label className="space-y-1">
            <span className="text-xs font-bold">Name</span>
            <input
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="min-h-11 w-full rounded-xl border border-border bg-background p-3 text-sm"
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs font-bold">Sent by</span>
            <select
              value={form.channel}
              disabled={!!form.templateId}
              onChange={(e) => setForm({ ...form, channel: e.target.value })}
              className="min-h-11 w-full rounded-xl border border-border bg-background p-3 text-sm disabled:opacity-60"
            >
              <option value="email">Email</option>
              <option value="whatsapp">WhatsApp</option>
              <option value="in_app">In the app</option>
              <option value="sms">SMS</option>
            </select>
          </label>
          <label className="space-y-1 md:col-span-2">
              <span className="text-xs font-bold">What it is for</span>
              <input
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                className="min-h-11 w-full rounded-xl border border-border bg-background p-3 text-sm"
              />
          </label>
          <label className="space-y-1 md:col-span-2">
            <span className="text-xs font-bold">Subject</span>
            <input
              value={form.subject}
              onChange={(e) => setForm({ ...form, subject: e.target.value })}
              className="min-h-11 w-full rounded-xl border border-border bg-background p-3 text-sm"
            />
          </label>
          <label className="space-y-1 md:col-span-2">
            <span className="text-xs font-bold">Message</span>
            <textarea
              rows={7}
              value={form.body}
              onChange={(e) => setForm({ ...form, body: e.target.value })}
              className="w-full rounded-xl border border-border bg-background p-3 text-sm"
            />
          </label>
          <label className="space-y-1 md:col-span-2">
            <span className="text-xs font-bold">Why did you change it? (if you like)</span>
            <input
              value={form.changeNote}
              onChange={(e) => setForm({ ...form, changeNote: e.target.value })}
              className="min-h-11 w-full rounded-xl border border-border bg-background p-3 text-sm"
            />
          </label>
        </div>
        <button
          type="button"
          disabled={saving === 'editor' || !form.body.trim() || (!form.templateId && !form.name.trim())}
          onClick={() => void saveVersion()}
          className="mt-4 min-h-11 touch-manipulation rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-primary-foreground disabled:opacity-50"
        >
          {saving === 'editor' ? 'Saving…' : 'Save'}
        </button>
      </section>

      )}

      <section className="space-y-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="font-bold">All wording</h2>
          </div>
          <div className="grid gap-2 sm:grid-cols-[minmax(14rem,1fr)_auto]">
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              aria-label="Search message templates"
              placeholder="Find one"
              className="min-h-11 rounded-xl border border-border bg-background px-3 text-sm"
            />
            <select
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value as typeof statusFilter)}
              className="min-h-11 rounded-xl border border-border bg-background px-3 text-sm"
            >
              <option value="all">All</option>
              <option value="draft">Not in use yet</option>
              <option value="approved">In use</option>
              <option value="retired">Stopped</option>
            </select>
          </div>
        </div>
        {loading && !templates.length ? (
          <p className="rounded-2xl border border-border bg-card p-8 text-sm text-muted-foreground">Loading…</p>
        ) : (
          visibleTemplates.map((template) => {
            const latest = template.versions[0];
            return (
              <article key={template.id} className="rounded-2xl border border-border bg-card p-5">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-bold">{template.name}</h3>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-xs font-bold ${
                          template.status === 'approved'
                            ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                            : template.status === 'retired'
                              ? 'border-border bg-muted text-muted-foreground'
                              : 'border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {{ draft: 'Not in use yet', approved: 'In use', retired: 'Stopped' }[template.status]}
                      </span>
                      <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-bold">{({ email: 'Email', whatsapp: 'WhatsApp', in_app: 'In the app', sms: 'SMS' } as Record<string, string>)[template.channel] ?? template.channel}</span>
                    </div>
                    <p className="mt-2 text-sm text-muted-foreground">{template.description}</p>
                    <p className="mt-2 text-xs text-muted-foreground">
                      {template.required_variables?.length ? `The system fills in: ${template.required_variables.join(', ').replace(/_/g, ' ')}` : ''}
                    </p>
                    <p className="mt-2 text-xs text-muted-foreground">
                      {template.createdByName ? `Written by ${template.createdByName}` : ''}
                      {template.approvedByName ? `${template.createdByName ? '. ' : ''}Chosen by ${template.approvedByName}` : ''}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Last 30 days: {template.delivery?.sent ?? 0} sent
                      {(template.delivery?.failed ?? 0) > 0 ? `, ${template.delivery?.failed} failed` : ''}
                      {(template.delivery?.suppressed ?? 0) > 0 ? `, ${template.delivery?.suppressed} held back` : ''}
                    </p>
                    {template.delivery?.lastError ? (
                      <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">{template.delivery.lastError}</p>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => edit(template)}
                      className="min-h-11 touch-manipulation rounded-lg border border-border px-3 py-2 text-xs font-bold"
                    >
                      Change
                    </button>
                    {latest ? (
                      <button
                        type="button"
                        disabled={saving === latest.id}
                        onClick={() => void request({ action: 'test', versionId: latest.id }, latest.id)}
                        className="min-h-11 touch-manipulation rounded-lg border border-primary px-3 py-2 text-xs font-bold text-primary disabled:opacity-50"
                      >
                        See it
                      </button>
                    ) : null}
                    {latest?.test_status === 'passed' && template.current_version_id !== latest.id ? (
                      <button
                        type="button"
                        disabled={saving === latest.id}
                        onClick={() => void request({ action: 'approve', versionId: latest.id }, latest.id)}
                        className="min-h-11 touch-manipulation rounded-lg bg-emerald-700 px-3 py-2 text-xs font-bold text-white disabled:opacity-50"
                      >
                        Use these words
                      </button>
                    ) : null}
                    {(template.delivery?.failed ?? 0) > 0 ? (
                      <Link
                        href={recoveryHref}
                        className="inline-flex min-h-11 touch-manipulation items-center rounded-lg border border-rose-500/30 px-3 py-2 text-xs font-bold text-rose-600 dark:text-rose-400"
                      >
                        Put failed ones right
                      </Link>
                    ) : null}
                    {template.status !== 'retired' ? (
                      <button
                        type="button"
                        disabled={saving === template.id}
                        onClick={() => { if (confirm(`Stop using “${template.name}”? You can bring it back later.`)) void request({ action: 'retire', templateId: template.id }, template.id); }}
                        className="min-h-11 touch-manipulation rounded-lg border border-rose-500/30 px-3 py-2 text-xs font-bold text-rose-600 dark:text-rose-400 disabled:opacity-50"
                      >
                        Stop using
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={saving === template.id}
                        onClick={() => void request({ action: 'restore', templateId: template.id }, template.id)}
                        className="min-h-11 touch-manipulation rounded-lg border border-emerald-500/30 px-3 py-2 text-xs font-bold text-emerald-700 dark:text-emerald-400 disabled:opacity-50"
                      >
                        Use again
                      </button>
                    )}
                  </div>
                </div>
                <details className="mt-3 border-t border-border">
                  <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold">Older wording ({template.versions.length})</summary>
                  <ul className="divide-y divide-border">
                    {template.versions.map((version) => (
                      <li key={version.id} className="py-2 text-sm">
                        <span className="font-semibold">Version {version.version_number}</span>
                        {template.current_version_id === version.id ? ' · in use' : ''}
                        {version.test_status === 'failed' ? ' · has a mistake' : ''}
                        <span className="block break-words text-muted-foreground">
                          {new Date(version.created_at).toLocaleDateString('en-GB')} · {version.createdByName || 'Writer not recorded'}{version.change_note ? ` · ${version.change_note}` : ''}
                        </span>
                      </li>
                    ))}
                  </ul>
                </details>
              </article>
            );
          })
        )}
        {!loading && visibleTemplates.length === 0 ? (
          <p className="rounded-2xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">Nothing matches.</p>
        ) : null}
      </section>
    </div>
  );
}
