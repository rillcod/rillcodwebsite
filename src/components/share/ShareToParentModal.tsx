// @refresh reset
'use client';

import { useState, useEffect, useCallback } from 'react';
import { XMarkIcon, ClipboardIcon, CheckIcon, PlusIcon, TrashIcon, ArrowPathIcon } from '@/lib/icons';

const WA_ICON = (
  <svg className="w-4 h-4 flex-shrink-0" viewBox="0 0 24 24" fill="currentColor">
    <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.890-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/>
  </svg>
);

type SavedGroup = { id: string; name: string; link: string; created_by?: string };

interface ShareToParentModalProps {
  open: boolean;
  onClose: () => void;
  defaultMessage: string;
  title?: string;
}

export default function ShareToParentModal({ open, onClose, defaultMessage, title }: ShareToParentModalProps) {
  const [tab, setTab] = useState<'individual' | 'group'>('individual');
  const [phone, setPhone] = useState('');
  const [message, setMessage] = useState(defaultMessage);
  const [copied, setCopied] = useState(false);
  const [copiedGroup, setCopiedGroup] = useState(false);

  // Group state
  const [groups, setGroups] = useState<SavedGroup[]>([]);
  const [loadingGroups, setLoadingGroups] = useState(false);
  const [savingGroup, setSavingGroup] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupLink, setNewGroupLink] = useState('');
  const [addingGroup, setAddingGroup] = useState(false);
  const [groupError, setGroupError] = useState<string | null>(null);

  useEffect(() => { setMessage(defaultMessage); }, [defaultMessage]);

  const fetchGroups = useCallback(async () => {
    setLoadingGroups(true);
    setGroupError(null);
    try {
      const res = await fetch('/api/whatsapp-groups');
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to load groups');
      setGroups(json.data ?? []);
    } catch (e: any) {
      setGroupError(e.message);
    } finally {
      setLoadingGroups(false);
    }
  }, []);

  useEffect(() => {
    if (open && tab === 'group') fetchGroups();
  }, [open, tab, fetchGroups]);

  if (!open) return null;

  const normalisePhone = (raw: string) => {
    const digits = raw.replace(/\D/g, '');
    if (digits.startsWith('0') && digits.length === 11) return '234' + digits.slice(1);
    if (digits.length >= 10) return digits;
    return digits;
  };

  const handleIndividualShare = () => {
    const encoded = encodeURIComponent(message);
    const num = normalisePhone(phone);
    if (navigator.share && !num) {
      navigator.share({ text: message }).catch(() => {});
    } else {
      window.open(num.length >= 10 ? `https://wa.me/${num}?text=${encoded}` : `https://wa.me/?text=${encoded}`, '_blank');
    }
  };

  const handleGroupShare = (group: SavedGroup) => {
    navigator.clipboard?.writeText(message).then(() => {
      setCopiedGroup(true);
      setTimeout(() => setCopiedGroup(false), 4000);
    });
    setTimeout(() => window.open(group.link, '_blank'), 150);
  };

  const handleCopy = () => {
    navigator.clipboard?.writeText(message).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  const handleSaveGroup = async () => {
    if (!newGroupName.trim() || !newGroupLink.trim()) return;
    setSavingGroup(true);
    setGroupError(null);
    try {
      const res = await fetch('/api/whatsapp-groups', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newGroupName.trim(), link: newGroupLink.trim() }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to save group');
      setGroups(prev => [...prev, json.data]);
      setNewGroupName('');
      setNewGroupLink('');
      setAddingGroup(false);
    } catch (e: any) {
      setGroupError(e.message);
    } finally {
      setSavingGroup(false);
    }
  };

  const handleDeleteGroup = async (id: string) => {
    if (!confirm('Remove this group?')) return;
    try {
      const res = await fetch(`/api/whatsapp-groups?id=${id}`, { method: 'DELETE' });
      if (!res.ok) { const j = await res.json(); throw new Error(j.error); }
      setGroups(prev => prev.filter(g => g.id !== id));
    } catch (e: any) {
      setGroupError(e.message);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title ? `Share to Parents: ${title}` : 'Share to Parents'}
      className="fixed inset-0 z-[200] bg-foreground/35 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div className="w-full sm:max-w-lg bg-background border border-border shadow-2xl flex flex-col max-h-[95dvh] sm:max-h-[85dvh]">

        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-border flex-shrink-0">
          <div>
            <p className="text-[10px] font-black text-[#25D366] uppercase tracking-widest flex items-center gap-2">
              {WA_ICON} Share to Parents
            </p>
            {title && <p className="text-sm font-bold text-foreground mt-0.5 truncate max-w-[300px]">{title}</p>}
          </div>
          <button onClick={onClose} className="p-2 hover:bg-muted transition-colors">
            <XMarkIcon className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-border flex-shrink-0">
          {(['individual', 'group'] as const).map(t => (
            <button key={t} onClick={() => setTab(t)}
              className={`flex-1 py-3 text-[10px] font-black uppercase tracking-widest transition-all ${
                tab === t ? 'text-[#25D366] border-b-2 border-[#25D366]' : 'text-muted-foreground hover:text-foreground'
              }`}>
              {t === 'individual' ? '👤 Individual Parent' : '👥 Class Group'}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">

          {/* ── Individual tab ── */}
          {tab === 'individual' && (
            <>
              <div>
                <label className="block text-[10px] font-black text-muted-foreground uppercase tracking-widest mb-1.5">
                  Parent's WhatsApp Number
                  <span className="normal-case font-normal ml-1">(optional — leave blank to pick from contacts)</span>
                </label>
                <input
                  type="tel"
                  value={phone}
                  onChange={e => setPhone(e.target.value)}
                  placeholder="e.g. 08012345678"
                  className="w-full px-4 py-2.5 bg-background border border-border text-sm text-foreground placeholder-muted-foreground focus:outline-none focus:border-[#25D366]/50 font-mono"
                />
                {phone && normalisePhone(phone).length >= 10 && (
                  <p className="text-[10px] text-[#25D366] mt-1 font-bold">→ Opens chat with +{normalisePhone(phone)}</p>
                )}
              </div>
              <MessageEditor message={message} onChange={setMessage} />
            </>
          )}

          {/* ── Group tab ── */}
          {tab === 'group' && (
            <>
              {groupError && (
                <div className="px-3 py-2 bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400 text-xs font-bold flex items-center justify-between">
                  {groupError}
                  <button onClick={() => setGroupError(null)}><XMarkIcon className="w-3.5 h-3.5" /></button>
                </div>
              )}

              {/* Saved groups list */}
              {loadingGroups ? (
                <div className="flex items-center gap-2 py-4 text-muted-foreground text-sm">
                  <ArrowPathIcon className="w-4 h-4 animate-spin" /> Loading groups…
                </div>
              ) : groups.length > 0 ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <p className="text-[10px] font-black text-muted-foreground uppercase tracking-widest">
                      Saved Groups <span className="text-[#25D366]">({groups.length})</span>
                    </p>
                    <button onClick={fetchGroups} className="text-muted-foreground hover:text-foreground transition-colors">
                      <ArrowPathIcon className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  {groups.map(g => (
                    <div key={g.id} className="flex items-center gap-2 p-3 bg-card border border-border">
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-bold text-foreground">{g.name}</p>
                        <p className="text-[10px] text-muted-foreground truncate">{g.link}</p>
                      </div>
                      <button
                        onClick={() => handleGroupShare(g)}
                        className="flex items-center gap-1.5 px-3 py-2 bg-[#25D366] hover:bg-[#20ba59] text-foreground font-black text-[10px] uppercase tracking-widest transition-all flex-shrink-0"
                      >
                        {WA_ICON} Send
                      </button>
                      <button onClick={() => handleDeleteGroup(g.id)}
                        className="p-2 text-rose-600/50 dark:text-rose-400/50 hover:text-rose-600 dark:hover:text-rose-400 transition-colors flex-shrink-0">
                        <TrashIcon className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              ) : !addingGroup && (
                <div className="bg-white/[0.03] border border-border p-4 space-y-1.5">
                  <p className="font-bold text-foreground text-xs">No groups saved yet</p>
                  <p className="text-xs text-muted-foreground">
                    Groups saved here are <strong>shared with all teachers and admin</strong> at your school — add once, everyone can use it.
                  </p>
                  <p className="text-xs text-muted-foreground mt-2">
                    To get a group invite link: open the group in WhatsApp → tap the group name → <strong>Invite via link</strong> → Copy link.
                  </p>
                </div>
              )}

              {copiedGroup && (
                <div className="flex items-center gap-2 px-3 py-2.5 bg-[#25D366]/10 border border-[#25D366]/30 text-[#25D366] text-xs font-bold">
                  <CheckIcon className="w-4 h-4 flex-shrink-0" />
                  Message copied to clipboard — just paste it in the group after WhatsApp opens
                </div>
              )}

              {/* Add group form */}
              {addingGroup ? (
                <div className="space-y-3 border border-[#25D366]/30 p-4 bg-[#25D366]/5">
                  <p className="text-[10px] font-black text-[#25D366] uppercase tracking-widest">Add WhatsApp Group</p>
                  <input
                    type="text"
                    placeholder="Group name (e.g. JSS1A Parents)"
                    value={newGroupName}
                    onChange={e => setNewGroupName(e.target.value)}
                    className="w-full px-4 py-2.5 bg-white/5 border border-border text-sm text-foreground placeholder-muted-foreground focus:outline-none focus:border-[#25D366]/50"
                  />
                  <input
                    type="url"
                    placeholder="https://chat.whatsapp.com/..."
                    value={newGroupLink}
                    onChange={e => setNewGroupLink(e.target.value)}
                    className="w-full px-4 py-2.5 bg-white/5 border border-border text-sm text-foreground placeholder-muted-foreground focus:outline-none focus:border-[#25D366]/50 font-mono text-xs"
                  />
                  <div className="flex gap-2">
                    <button onClick={() => { setAddingGroup(false); setNewGroupName(''); setNewGroupLink(''); }}
                      className="flex-1 py-2.5 border border-border text-muted-foreground text-[10px] font-black uppercase tracking-widest hover:text-foreground transition-colors">
                      Cancel
                    </button>
                    <button onClick={handleSaveGroup}
                      disabled={!newGroupName.trim() || !newGroupLink.trim() || savingGroup}
                      className="flex-1 py-2.5 bg-[#25D366] hover:bg-[#20ba59] disabled:opacity-40 text-foreground text-[10px] font-black uppercase tracking-widest transition-colors flex items-center justify-center gap-2">
                      {savingGroup ? <ArrowPathIcon className="w-3.5 h-3.5 animate-spin" /> : null}
                      {savingGroup ? 'Saving…' : 'Save Group'}
                    </button>
                  </div>
                </div>
              ) : (
                <button onClick={() => setAddingGroup(true)}
                  className="flex items-center gap-2 w-full py-3 border border-dashed border-[#25D366]/30 text-[#25D366] text-[10px] font-black uppercase tracking-widest hover:bg-[#25D366]/5 transition-colors justify-center">
                  <PlusIcon className="w-3.5 h-3.5" /> Add WhatsApp Group
                </button>
              )}

              <MessageEditor message={message} onChange={setMessage} />
            </>
          )}
        </div>

        {/* Footer actions */}
        <div className="flex gap-2 p-4 border-t border-border flex-shrink-0">
          <button onClick={handleCopy}
            className="flex items-center gap-2 px-4 py-3 bg-white/[0.06] border border-border text-muted-foreground hover:text-foreground font-black text-[10px] uppercase tracking-widest transition-all flex-shrink-0">
            {copied ? <><CheckIcon className="w-4 h-4 text-emerald-600 dark:text-emerald-400" /> Copied</> : <><ClipboardIcon className="w-4 h-4" /> Copy</>}
          </button>
          {tab === 'individual' && (
            <button onClick={handleIndividualShare} disabled={!message.trim()}
              className="flex-1 flex items-center justify-center gap-2 py-3 bg-[#25D366] hover:bg-[#20ba59] disabled:opacity-40 text-foreground font-black text-sm uppercase tracking-widest transition-all shadow-lg shadow-[#25D366]/20">
              {WA_ICON} Open in WhatsApp
            </button>
          )}
          {tab === 'group' && !loadingGroups && groups.length === 0 && (
            <div className="flex-1 flex items-center justify-center py-3 bg-white/[0.04] border border-border text-muted-foreground text-[10px] font-bold uppercase tracking-widest">
              Add a group above to share
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function MessageEditor({ message, onChange }: { message: string; onChange: (v: string) => void }) {
  return (
    <div>
      <label className="block text-[10px] font-black text-muted-foreground uppercase tracking-widest mb-1.5">
        Message <span className="normal-case font-normal">(tap to edit before sending)</span>
      </label>
      <textarea
        value={message}
        onChange={e => onChange(e.target.value)}
        rows={9}
        className="w-full px-4 py-3 bg-white/5 border border-border text-sm text-foreground font-mono leading-relaxed focus:outline-none focus:border-[#25D366]/50 resize-none"
      />
      <p className="text-[10px] text-muted-foreground mt-1">{message.length} chars</p>
    </div>
  );
}
