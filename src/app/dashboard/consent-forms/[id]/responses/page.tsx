'use client';

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { HdQrCode } from '@/components/qr/HdQrCode';
import { downloadQrCard } from '@/lib/qr-card';
import { HD_QR_DISPLAY_PX, HD_QR_PRINT_LARGE_PX, HD_QR_PRINT_PX } from '@/lib/qr/hd-qr';
import { useParams, useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/auth-context';
import { createClient } from '@/lib/supabase/client';
import { isClosedClass } from '@/lib/classes/naming';
import { toast } from 'sonner';
import { brandContact } from '@/config/brand';
import { consentAccessUrl } from '@/lib/consent/access-code';
import { CorrectChild, type ChildToCorrect } from '@/components/consent/CorrectChild';
import {
  ArrowLeftIcon, ArrowPathIcon, PrinterIcon, UserGroupIcon,
  MagnifyingGlassIcon, CheckCircleIcon, ArrowDownTrayIcon,
} from '@/lib/icons';

// ── Types ─────────────────────────────────────────────────────────────────────

interface ConsentForm {
  id: string;
  access_code: string;
  title: string;
  body: string;
  form_type: string;
  due_date: string | null;
  school_id?: string | null;
  class_id?: string | null;
  enrollment_type?: string | null;
  academic_offering_id?: string | null;
  is_public: boolean;
  schools?: { name: string } | null;
}

interface Signatory {
  id: string;
  signed_at: string;
  response_data: Record<string, unknown> | null;
  portal_users: { full_name: string | null; email: string | null; phone: string | null } | null;
}

interface FormLead {
  id: string;
  submitted_at: string;
  email: string | null;
  child_current_school: string | null;
  response_data: Record<string, unknown>;
  status: 'new' | 'contacted' | 'enrolled' | 'lost';
  match_status: string | null;
  match_confidence: 'high' | 'medium' | 'low' | null;
  match_notes: string | null;
  match_candidate: { id: string; full_name: string; section_class: string | null } | null;
  matched_student_id: string | null;
  matched_parent_id: string | null;
  contact_id: string | null;
  prospect_id: string | null;
  child_links: Array<{
    child_index: number;
    student_portal_user_id: string;
    student_name: string | null;
    link_status: 'candidate' | 'approved' | 'onboarded' | 'unlinked' | 'reverted';
  }>;
}

type AdditionalLink = {
  childIndex: number;
  studentId: string;
  studentName: string;
};

type WorkflowFilter = 'all' | 'needs_action' | 'review' | 'contact_details' | 'create_portal' | 'link_child' | 'send_login' | 'complete';

function getLeadWorkflowState(lead: FormLead): {
  key: Exclude<WorkflowFilter, 'all' | 'needs_action'>;
  label: string;
  description: string;
  rank: number;
  tone: string;
} {
  const rd = (lead.response_data ?? {}) as Record<string, unknown>;
  const activeChildIndices = new Set(
    (lead.child_links ?? [])
      .filter(link => ['approved', 'onboarded'].includes(link.link_status))
      .map(link => link.child_index),
  );
  if (lead.matched_student_id) activeChildIndices.add(0);

  const children = Array.isArray(rd.children) ? rd.children : null;
  const childCount = children?.length || 1;
  const credentialsSent = Array.isArray(rd.portal_credentials_sent) && rd.portal_credentials_sent.length > 0;

  if (lead.match_status === 'pending_review') {
    return { key: 'review', label: 'Review match', description: 'Confirm the suggested student record.', rank: 0, tone: 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300' };
  }
  if (!(lead.email || rd.parent_email)) {
    return { key: 'contact_details', label: 'Contact details needed', description: 'Add a parent email before creating portal access.', rank: 1, tone: 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300' };
  }
  if (!lead.matched_parent_id) {
    return { key: 'create_portal', label: 'Set up portal', description: 'Create or connect the family portal.', rank: 2, tone: 'border-blue-500/30 bg-blue-500/10 text-blue-700 dark:text-blue-300' };
  }
  if (activeChildIndices.size < childCount) {
    return { key: 'link_child', label: 'Link child', description: 'Connect every child to the correct record.', rank: 3, tone: 'border-violet-500/30 bg-violet-500/10 text-violet-700 dark:text-violet-300' };
  }
  if (!credentialsSent) {
    return { key: 'send_login', label: 'Send login', description: 'Deliver secure portal access to the parent.', rank: 4, tone: 'border-cyan-500/30 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300' };
  }
  return { key: 'complete', label: 'Ready', description: 'Portal access and child records are connected.', rank: 5, tone: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' };
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function esc(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function progLabel(cat: string) {
  if (cat === 'young_innovators') return 'Young Innovators';
  if (cat === 'teen_developers')  return 'Teen Developers';
  return cat || '—';
}

function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}
function fmtTime(iso: string) {
  return new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

const STATUS_CFG = {
  new:       { label: 'New',       cls: 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/20' },
  contacted: { label: 'Contacted', cls: 'bg-blue-500/10 text-blue-700 dark:text-blue-400 border-blue-500/20' },
  enrolled:  { label: 'Enrolled',  cls: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20' },
  lost:      { label: 'Lost',      cls: 'bg-muted text-muted-foreground border-border' },
} as const;

const btnQuiet =
  'inline-flex items-center justify-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-xs font-medium text-foreground hover:bg-muted transition-colors disabled:opacity-50 whitespace-nowrap';
const btnQuietMuted =
  'inline-flex items-center justify-center gap-1 rounded-md border border-transparent px-2 py-1 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted transition-colors disabled:opacity-50 whitespace-nowrap';
const btnQuietDanger =
  'inline-flex items-center justify-center gap-1 rounded-md border border-transparent px-2 py-1 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 transition-colors disabled:opacity-50 whitespace-nowrap';
const btnPrimary =
  'inline-flex items-center justify-center gap-1.5 rounded-md bg-primary px-3 py-2 text-xs font-medium text-primary-foreground hover:bg-primary/90 transition-colors disabled:opacity-50 whitespace-nowrap';
const btnSecondary =
  'inline-flex items-center justify-center gap-1.5 rounded-md border border-border bg-background px-3 py-2 text-xs font-medium text-foreground hover:bg-muted transition-colors disabled:opacity-50 whitespace-nowrap';
const metaLabel = 'text-[10px] font-medium uppercase tracking-wide text-muted-foreground';
const metaValue = 'text-xs text-foreground';
const metaOk = 'text-xs font-medium text-emerald-700 dark:text-emerald-400';
const metaWarn = 'text-xs font-medium text-amber-700 dark:text-amber-400';

// ── Print helpers (self-contained) ────────────────────────────────────────────

function fillPlaceholders(text: string, data: Record<string, string>): string {
  const map: Record<string, string> = {
    'parent name': data.parentName, 'parent_name': data.parentName,
    'guardian name': data.parentName, 'guardian_name': data.parentName,
    'child name': data.childName, 'child_name': data.childName,
    'student name': data.childName, 'student_name': data.childName,
    'date': data.date, 'submission date': data.date,
    'programme': data.programme, 'program': data.programme, 'program_category': data.programme,
    'child age': data.childAge, 'child_age': data.childAge, 'age': data.childAge,
    'class': data.childClass, 'child class': data.childClass, 'child_class': data.childClass,
    // [School] → the Rillcod school/branch running this form
    'school': data.school ?? data.currentSchool,
    'school name': data.school ?? data.currentSchool,
    'branch': data.school ?? data.currentSchool,
    // [Current School] → the child's current school
    'current school': data.currentSchool, 'child school': data.currentSchool,
  };
  return text.replace(/\{\{([^}]+)\}\}|\{([^}]+)\}|\[([^\]]+)\]/gi, (_m, p1, p2, p3) => {
    const key = (p1 ?? p2 ?? p3 ?? '').toLowerCase().trim();
    return map[key] ?? _m;
  });
}

function printFilledForm(form: ConsentForm, lead: FormLead, appBase: string) {
  const win = window.open('', '_blank', 'width=860,height=1100');
  if (!win) return;
  const rd       = (lead.response_data ?? {}) as Record<string, unknown>;
  const str      = (k: string) => (rd[k] as string) ?? '';
  const sub      = new Date(lead.submitted_at);
  const dateStr  = sub.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const dateShort = sub.toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' });
  const timeStr  = sub.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const shortRef = 'RC-' + lead.id.slice(0, 8).toUpperCase();
  const parentName  = str('parent_name') || 'Parent/Guardian';
  const childName   = str('child_name')  || '—';
  const schoolName  = form.schools?.name ?? 'Rillcod Technologies';
  const pLabel   = str('program_category') === 'young_innovators' ? 'Young Innovators — PRY (Ages 5–10)'
                 : str('program_category') === 'teen_developers'  ? 'Teen Developers — SEC (Ages 11–19)'
                 : str('program_category') || '—';
  const pShort   = str('program_category') === 'young_innovators' ? 'Young Innovators'
                 : str('program_category') === 'teen_developers'  ? 'Teen Developers'
                 : str('program_category') || 'Coding Programme';
  const devicesArr = Array.isArray(rd.devices) ? (rd.devices as string[]).join(', ') : '';
  const multiChildren = Array.isArray(rd.children) && (rd.children as unknown[]).length > 1
    ? (rd.children as Array<Record<string, string>>)
    : null;

  // Fill placeholders in the form body with actual submission values
  const filledBody = fillPlaceholders(form.body, {
    parentName,
    childName,
    date:         dateShort,
    programme:    pShort,
    childAge:     str('child_age'),
    childClass:   str('child_class'),
    currentSchool: lead.child_current_school || str('child_current_school'),
    school:       schoolName,
  })
    // Also replace underscore-based blanks e.g. _____ (parent/guardian name)
    .replace(/_+(\s*\(parent[\s/]*guardian name\))?/gi, parentName)
    .replace(/_+(\s*\(child['']?s?\s*name\))?/gi, childName);

  const row = (label: string, value: string) =>
    `<tr><td class="lbl">${label}</td><td class="val">${value || '—'}</td></tr>`;
  const assessmentRows = [
    str('prior_coding') && row('Prior coding experience',
      str('prior_coding') === 'yes' ? `Yes${str('prior_platform') ? ` — ${str('prior_platform')}` : ''}` : 'No'),
    devicesArr && row('Available device(s)', esc(devicesArr)),
    str('learning_goal') && row('Primary learning goal', esc(str('learning_goal'))),
    str('preferred_schedule') && row('Preferred schedule', esc(str('preferred_schedule'))),
    str('how_heard') && row('How they heard about us', esc(str('how_heard'))),
    str('special_notes') && row('Special notes / medical info', esc(str('special_notes'))),
  ].filter(Boolean).join('');

  const secNum = (n: number) => `<span class="sec-num">0${n}</span>`;

  win.document.write(`<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">
<title>${shortRef} — ${esc(form.title)}</title>
<style>
@page{margin:0;size:A4 portrait}
*{box-sizing:border-box;margin:0;padding:0;print-color-adjust:exact;-webkit-print-color-adjust:exact}
body{font-family:'Segoe UI',Arial,Helvetica,sans-serif;font-size:10pt;color:#1a1a1a;background:#fff}

/* ── Letterhead ── */
.lh{background:#0d0d0f;print-color-adjust:exact;-webkit-print-color-adjust:exact;padding:20px 30px 16px;display:flex;align-items:center;justify-content:space-between;gap:20px}
.lh-logo{height:50px;width:auto;object-fit:contain;flex-shrink:0}
.lh-div{width:1px;height:46px;background:rgba(255,255,255,0.15);flex-shrink:0}
.lh-co{flex:1}.lh-name{font-size:16pt;font-weight:900;color:#fff !important;letter-spacing:-0.3px}
.lh-tag{font-size:7pt;color:#aaa !important;text-transform:uppercase;letter-spacing:1.8px;margin-top:3px}
.lh-contact{text-align:right;color:#aaa !important;font-size:7.5pt;line-height:1.9;flex-shrink:0}
.lh-contact a{color:#f5a623 !important;text-decoration:none}
.accent{height:3px;background:linear-gradient(90deg,#f5a623 0%,#f5c84a 60%,#fff3 100%);print-color-adjust:exact;-webkit-print-color-adjust:exact}

/* ── Document header ── */
.doc-wrap{padding:24px 32px 20px}
.doc-eyebrow{font-size:7pt;font-weight:800;letter-spacing:3px;text-transform:uppercase;color:#f5a623;margin-bottom:6px}
.doc-title{font-size:17pt;font-weight:900;color:#0d0d0f;line-height:1.2;margin-bottom:12px}
.doc-meta-bar{display:flex;gap:0;border:1px solid #e4e4e7;border-radius:8px;overflow:hidden;margin-bottom:20px}
.meta-cell{flex:1;padding:9px 14px;border-right:1px solid #e4e4e7}
.meta-cell:last-child{border-right:none}
.meta-lbl{font-size:6.5pt;font-weight:800;letter-spacing:1.5px;text-transform:uppercase;color:#888;margin-bottom:3px}
.meta-val{font-size:9.5pt;font-weight:700;color:#111}
.meta-val.mono{font-family:'Courier New',monospace;color:#f5a623;font-size:10pt}

/* ── Sections ── */
.sec{margin-bottom:18px}
.sec-head{display:flex;align-items:center;gap:8px;margin-bottom:10px;padding-bottom:5px;border-bottom:1.5px solid #111}
.sec-num{display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;background:#0d0d0f;color:#f5a623 !important;font-size:7.5pt;font-weight:900;border-radius:3px;flex-shrink:0;print-color-adjust:exact;-webkit-print-color-adjust:exact}
.sec-title{font-size:7.5pt;font-weight:900;letter-spacing:2.5px;text-transform:uppercase;color:#111}
.dt{width:100%;border-collapse:collapse}
.dt td{padding:6.5px 8px 6.5px 0;border-bottom:1px solid #f0f0f0;vertical-align:top;font-size:9.5pt}
.dt .lbl{width:40%;font-weight:700;color:#555;padding-right:12px}
.dt .val{color:#111}
.prog-pill{display:inline-block;background:#0d0d0f;color:#f5a623 !important;font-size:8pt;font-weight:900;padding:3px 11px;border-radius:20px;letter-spacing:0.3px;print-color-adjust:exact;-webkit-print-color-adjust:exact}

/* ── Consent body ── */
.consent-box{border:1px solid #d4d4d4;border-radius:6px;overflow:hidden;margin-top:6px}
.consent-box-header{background:#0d0d0f;print-color-adjust:exact;-webkit-print-color-adjust:exact;padding:7px 14px;display:flex;align-items:center;justify-content:space-between}
.consent-box-label{font-size:7pt;font-weight:800;letter-spacing:2px;text-transform:uppercase;color:#f5a623 !important}
.consent-box-name{font-size:8pt;font-weight:700;color:#fff !important}
.consent-text{padding:14px 16px;background:#fafafa;print-color-adjust:exact;-webkit-print-color-adjust:exact;font-size:9.5pt;line-height:1.8;white-space:pre-wrap;color:#222;font-family:Georgia,'Times New Roman',serif}
.consent-highlight{color:#0d0d0f !important;font-weight:700;text-decoration:underline;text-decoration-color:#f5a623}

/* ── Digital acknowledgement ── */
.ack{margin-top:18px;border:1.5px solid #16a34a;border-radius:8px;overflow:hidden;print-color-adjust:exact;-webkit-print-color-adjust:exact}
.ack-header{background:#16a34a;print-color-adjust:exact;-webkit-print-color-adjust:exact;padding:8px 16px;display:flex;align-items:center;gap:8px}
.ack-icon{font-size:13pt;line-height:1}
.ack-title{font-size:8pt;font-weight:900;color:#fff !important;letter-spacing:1px;text-transform:uppercase}
.ack-body{padding:12px 16px;background:#f0fdf4;print-color-adjust:exact;-webkit-print-color-adjust:exact;display:flex;gap:24px}
.ack-field{flex:1}
.ack-field-lbl{font-size:6.5pt;font-weight:800;letter-spacing:1.5px;text-transform:uppercase;color:#15803d;margin-bottom:3px}
.ack-field-val{font-size:9.5pt;font-weight:700;color:#052e16}
.ack-field-val.big{font-size:11pt;color:#0d0d0f}

/* ── Footer ── */
.footer{margin-top:20px;padding-top:9px;border-top:1px solid #e4e4e7;display:flex;justify-content:space-between;align-items:center;font-size:7pt;color:#aaa}
.footer .mono{font-family:'Courier New',monospace;font-weight:700;color:#666}

.print-btn{position:fixed;top:16px;right:16px;background:#0d0d0f;color:#fff;border:none;padding:10px 20px;font-size:12px;font-weight:800;border-radius:8px;cursor:pointer;box-shadow:0 4px 16px rgba(0,0,0,0.3);z-index:999;letter-spacing:0.3px}
@media print{.print-btn{display:none!important}}
</style></head><body>
<button class="print-btn" onclick="window.print()">Print Now</button>

<div class="lh">
  <img src="${appBase}/images/logoB.png" class="lh-logo" alt="Rillcod" />
  <div class="lh-div"></div>
  <div class="lh-co">
    <div class="lh-name">${form.schools?.name ? esc(form.schools.name.toUpperCase()) : 'RILLCOD TECHNOLOGIES'}</div>
    <div class="lh-tag">${form.schools?.name ? 'via Rillcod Technologies' : 'Empowering Young Minds Through Code'}</div>
  </div>
  <div class="lh-contact">
    <div>${brandContact.phone}</div>
    <div><a href="mailto:${brandContact.email}">${brandContact.email}</a></div>
    <div>www.rillcod.com</div>
  </div>
</div>
<div class="accent"></div>

<div class="doc-wrap">
  <div class="doc-eyebrow">Consent Form · Submission Record</div>
  <div class="doc-title">${esc(form.title)}</div>

  <div class="doc-meta-bar">
    <div class="meta-cell">
      <div class="meta-lbl">Reference No.</div>
      <div class="meta-val mono">${shortRef}</div>
    </div>
    <div class="meta-cell">
      <div class="meta-lbl">School / Branch</div>
      <div class="meta-val" style="font-weight:900;color:#0d0d0f">${esc(schoolName)}</div>
    </div>
    <div class="meta-cell">
      <div class="meta-lbl">Date Submitted</div>
      <div class="meta-val">${dateStr}</div>
    </div>
    <div class="meta-cell">
      <div class="meta-lbl">Time</div>
      <div class="meta-val">${timeStr}</div>
    </div>
    <div class="meta-cell">
      <div class="meta-lbl">Form Type</div>
      <div class="meta-val">${form.form_type === 'assessment' ? 'Assessment' : 'Registration'}</div>
    </div>
  </div>

  <!-- 01 · Parent / Guardian -->
  <div class="sec">
    <div class="sec-head">${secNum(1)}<span class="sec-title">Parent / Guardian Details</span></div>
    <table class="dt">
      ${row('Full Name', `<strong>${esc(parentName)}</strong>`)}
      ${row('Email Address', esc(lead.email || str('parent_email') || '—'))}
      ${row('WhatsApp / Phone', esc(str('parent_whatsapp') || '—'))}
    </table>
  </div>

  <!-- 02 · Child -->
  <div class="sec">
    <div class="sec-head">${secNum(2)}<span class="sec-title">Child${multiChildren ? 'ren&rsquo;s' : '&rsquo;s'} Information${multiChildren ? ` (${multiChildren.length} enrolled)` : ''}</span></div>
    ${multiChildren
      ? multiChildren.map((child, ci) => `
        <div style="margin-bottom:${ci < multiChildren.length - 1 ? '12px' : '0'};padding-bottom:${ci < multiChildren.length - 1 ? '12px' : '0'};border-bottom:${ci < multiChildren.length - 1 ? '1px dashed #e4e4e7' : 'none'}">
          <div style="font-size:7pt;font-weight:800;letter-spacing:2px;text-transform:uppercase;color:#f5a623;margin-bottom:6px">Child ${ci + 1}</div>
          <table class="dt">
            ${row('Full Name', `<strong>${esc(child.name || '—')}</strong>`)}
            ${child.gender ? row('Gender', child.gender === 'male' ? 'Male' : 'Female') : ''}
            ${row('Age', esc(child.age || '—'))}
            ${row('Class / Grade', esc(child.class || '—'))}
            ${child.school ? row('Current School', esc(child.school)) : ''}
            <tr><td class="lbl">Programme</td><td class="val"><span class="prog-pill">${esc(
              child.program === 'young_innovators' ? 'Young Innovators — PRY' :
              child.program === 'teen_developers'  ? 'Teen Developers — SEC' :
              child.program || '—'
            )}</span></td></tr>
          </table>
        </div>`).join('')
      : `<table class="dt">
          ${row('Full Name', `<strong>${esc(childName)}</strong>`)}
          ${str('child_gender') ? row('Gender', str('child_gender') === 'male' ? 'Male' : 'Female') : ''}
          ${row('Age', esc(str('child_age') || '—'))}
          ${row('Class / Grade', esc(str('child_class') || '—'))}
          ${row('Current School', esc(lead.child_current_school || str('child_current_school') || '—'))}
          <tr><td class="lbl">Programme Selected</td><td class="val"><span class="prog-pill">${esc(pLabel)}</span></td></tr>
        </table>`
    }
  </div>

  ${assessmentRows ? `
  <!-- 03 · Assessment -->
  <div class="sec">
    <div class="sec-head">${secNum(3)}<span class="sec-title">Assessment &amp; Background</span></div>
    <table class="dt">${assessmentRows}</table>
  </div>` : ''}

  <!-- Consent Statement -->
  <div class="sec">
    <div class="sec-head">${secNum(assessmentRows ? 4 : 3)}<span class="sec-title">Consent Statement</span></div>
    <div class="consent-box">
      <div class="consent-box-header">
        <span class="consent-box-label">Consented by</span>
        <span class="consent-box-name">${esc(parentName)}</span>
      </div>
      <div class="consent-text">${esc(filledBody).replace(esc(parentName), `<span class="consent-highlight">${esc(parentName)}</span>`).replace(esc(childName), `<span class="consent-highlight">${esc(childName)}</span>`)}</div>
    </div>
  </div>

  <!-- Digital Acknowledgement -->
  <div class="ack">
    <div class="ack-header">
      <span class="ack-icon">✓</span>
      <span class="ack-title">Digital Consent Acknowledged</span>
    </div>
    <div class="ack-body">
      <div class="ack-field">
        <div class="ack-field-lbl">Consenting Party</div>
        <div class="ack-field-val big">${esc(parentName)}</div>
      </div>
      <div class="ack-field">
        <div class="ack-field-lbl">On Behalf Of</div>
        <div class="ack-field-val big">${multiChildren ? multiChildren.map(c => esc(c.name || '—')).join(', ') : esc(childName)}</div>
      </div>
      <div class="ack-field">
        <div class="ack-field-lbl">Submitted On</div>
        <div class="ack-field-val">${dateStr}<br/><span style="font-weight:400;font-size:8.5pt;color:#166534">at ${timeStr} via rillcod.com/consent</span></div>
      </div>
      <div class="ack-field">
        <div class="ack-field-lbl">Reference</div>
        <div class="ack-field-val" style="font-family:'Courier New',monospace;color:#f5a623;font-size:10.5pt">${shortRef}</div>
      </div>
    </div>
  </div>

  <div class="footer">
    <span class="mono">${shortRef}</span>
    <span>Rillcod Technologies &mdash; ${esc(form.title)}</span>
    <span>Confidential &middot; For Internal Use Only</span>
  </div>
</div>
</body></html>`);
  win.document.close();
}

function printDataSheet(form: ConsentForm, leads: FormLead[], sigs: Signatory[], appBase: string) {
  const win = window.open('', '_blank', 'width=1100,height=900');
  if (!win) return;
  const printed    = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  const schoolName = form.schools?.name ?? '';
  const isAssessment = form.form_type === 'assessment';
  const statusLabel = (s: string) => ({ new: 'New', contacted: 'Contacted', enrolled: 'Enrolled', lost: 'Lost' }[s] ?? s);

  const leadRows = leads.map((lead, i) => {
    const rd  = (lead.response_data ?? {}) as Record<string, unknown>;
    const str = (k: string) => (rd[k] as string) ?? '';
    const sub = new Date(lead.submitted_at);
    const devs = Array.isArray(rd.devices) ? (rd.devices as string[]).join(', ') : '';
    const prog = progLabel(str('program_category'));
    const stat = statusLabel(lead.status ?? 'new');
    const statCls = lead.status === 'enrolled' ? 'enrolled' : lead.status === 'contacted' ? 'contacted' : lead.status === 'lost' ? 'lost' : 'new-s';
    return `<tr class="data-row">
      <td class="num">${i + 1}</td>
      <td class="date-col">${sub.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}<br/><span class="time">${sub.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</span></td>
      <td><strong>${esc(str('parent_name') || '—')}</strong><br/><span class="sub">${esc(lead.email || str('parent_email') || '')}</span><br/><span class="sub">${esc(str('parent_whatsapp') || '')}</span></td>
      <td><strong>${esc(str('child_name') || '—')}</strong><br/><span class="sub">${str('child_gender') ? (str('child_gender') === 'male' ? 'Male' : 'Female') + ' · ' : ''}Age ${esc(str('child_age') || '—')} · ${esc(str('child_class') || '—')}</span></td>
      <td><span class="sub">${esc(lead.child_current_school || str('child_current_school') || '—')}</span></td>
      <td><span class="prog">${esc(prog)}</span></td>
      ${isAssessment ? `<td><span class="sub">${str('prior_coding') === 'yes' ? 'Yes' + (str('prior_platform') ? ': ' + esc(str('prior_platform')) : '') : str('prior_coding') === 'no' ? 'No' : '—'}</span></td><td><span class="sub">${esc(devs || '—')}</span></td><td><span class="sub">${esc(str('learning_goal') || '—')}</span></td><td><span class="sub">${esc(str('preferred_schedule') || '—')}</span></td>` : ''}
      <td><span class="stat ${statCls}">${stat}</span></td>
      <td><span class="sub">${esc(str('special_notes') || '')}</span></td>
    </tr>`;
  }).join('');

  const sigRows = sigs.map((s, i) => {
    const rd   = (s.response_data ?? {}) as Record<string, unknown>;
    const str2 = (k: string) => (rd[k] as string) ?? '';
    const sub  = new Date(s.signed_at);
    return `<tr class="data-row sig-row">
      <td class="num">${leads.length + i + 1}</td>
      <td class="date-col">${sub.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}<br/><span class="time">${sub.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</span></td>
      <td><strong>${esc(s.portal_users?.full_name ?? '—')}</strong><span class="portal-tag">Portal</span><br/><span class="sub">${esc(s.portal_users?.email ?? '')}</span></td>
      <td><strong>${esc(str2('child_name') || '—')}</strong><br/><span class="sub">${str2('child_gender') ? (str2('child_gender') === 'male' ? 'Male' : 'Female') + ' · ' : ''}Age ${esc(str2('child_age') || '—')} · ${esc(str2('child_class') || '—')}</span></td>
      <td>—</td>
      <td><span class="prog">${esc(progLabel(str2('program_category')))}</span></td>
      ${isAssessment ? '<td>—</td><td>—</td><td>—</td><td>—</td>' : ''}
      <td><span class="stat enrolled">Signed</span></td>
      <td></td>
    </tr>`;
  }).join('');

  const totalRows = leads.length + sigs.length;
  win.document.write(`<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">
<title>Data Sheet — ${esc(form.title)}</title>
<style>
@page{margin:10mm 8mm;size:A4 landscape}*{box-sizing:border-box;margin:0;padding:0}
body{font-family:Arial,Helvetica,sans-serif;font-size:8pt;color:#111;background:#fff}
.letterhead{background:#0d0d0f;padding:14px 18px;display:flex;align-items:center;justify-content:space-between;gap:16px}
.letterhead-logo{height:40px;width:auto;object-fit:contain}
.letterhead-div{width:1px;height:38px;background:rgba(255,255,255,0.2)}
.co-name{font-size:13pt;font-weight:900;color:#fff}.co-tag{font-size:6.5pt;color:#999;letter-spacing:1.5px;text-transform:uppercase;margin-top:2px}
.lh-contact{text-align:right;color:#999;font-size:7pt;line-height:1.7}
.accent-strip{height:3px;background:linear-gradient(90deg,#f5a623,#f5c84a)}
.doc-hdr{padding:10px 18px 8px;display:flex;justify-content:space-between;align-items:flex-end;border-bottom:1.5px solid #111}
.doc-type{font-size:6.5pt;font-weight:900;letter-spacing:2.5px;text-transform:uppercase;color:#f5a623}
.doc-title{font-size:12pt;font-weight:900;color:#0d0d0f;margin-top:2px}
.doc-meta{text-align:right;font-size:7.5pt;color:#555;line-height:1.8}.doc-meta strong{color:#111}
.stats-bar{display:flex;gap:0;border-bottom:1px solid #e0e0e0}
.stat-cell{flex:1;padding:6px 14px;border-right:1px solid #e0e0e0}.stat-cell:last-child{border-right:none}
.stat-num{font-size:13pt;font-weight:900;color:#0d0d0f;line-height:1}
.stat-lbl{font-size:6pt;font-weight:700;text-transform:uppercase;letter-spacing:1.5px;color:#888;margin-top:2px}
.wrap{padding:0 8px 12px}
table{width:100%;border-collapse:collapse;margin-top:8px}
thead th{background:#0d0d0f;color:#fff;font-size:7pt;font-weight:700;letter-spacing:0.5px;text-transform:uppercase;padding:6px 7px;text-align:left;white-space:nowrap;border-right:1px solid #333}
thead th:last-child{border-right:none}
.data-row td{padding:6px 7px;border-bottom:1px solid #ebebeb;vertical-align:top;font-size:7.5pt;border-right:1px solid #f0f0f0}
.data-row:nth-child(even) td{background:#f9f9f9}.sig-row td{background:#f0f8ff!important}
.num{color:#aaa;font-size:7pt;text-align:center;width:24px}.date-col{white-space:nowrap;width:72px}
.time{color:#999;font-size:6.5pt}.sub{color:#666;font-size:7pt;display:block;margin-top:1px}
strong{font-size:8pt}
.prog{display:inline-block;background:#0d0d0f;color:#f5a623;font-size:6.5pt;font-weight:900;padding:2px 6px;border-radius:3px;white-space:nowrap}
.stat{display:inline-block;font-size:6.5pt;font-weight:900;padding:2px 6px;border-radius:3px;white-space:nowrap}
.new-s{background:#fff7e0;color:#b45309}.contacted{background:#e0f0ff;color:#1d4ed8}
.enrolled{background:#e0f9ec;color:#166534}.lost{background:#f0f0f0;color:#777}
.portal-tag{display:inline-block;background:#0369a1;color:#fff;font-size:6pt;font-weight:700;padding:1px 5px;border-radius:3px;margin-left:4px}
.page-footer{padding:6px 18px;border-top:1px solid #ccc;display:flex;justify-content:space-between;align-items:center;font-size:6.5pt;color:#999}
.page-footer strong{color:#555}
.print-btn{position:fixed;top:14px;right:14px;background:#0d0d0f;color:#fff;border:none;padding:10px 20px;font-size:13px;font-weight:bold;border-radius:8px;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,0.25);z-index:1000;font-family:Arial}
@media print{.print-btn{display:none!important}}
</style></head><body>
<button class="print-btn" onclick="window.print()">🖨️ Print Sheet</button>
<div class="letterhead">
  <img src="${appBase}/images/logoB.png" class="letterhead-logo" alt="Rillcod" />
  <div class="letterhead-div"></div>
  <div><div class="co-name">${schoolName ? esc(schoolName.toUpperCase()) : 'RILLCOD TECHNOLOGIES'}</div><div class="co-tag">${schoolName ? 'via Rillcod Technologies' : 'Empowering Young Minds Through Code'}</div></div>
  <div class="lh-contact">${brandContact.phone} · ${brandContact.email} · www.rillcod.com</div>
</div>
<div class="accent-strip"></div>
<div class="doc-hdr">
  <div><div class="doc-type">Response Data Sheet</div><div class="doc-title">${esc(form.title)}</div></div>
  <div class="doc-meta"><div><strong>Printed:</strong> ${printed}</div><div><strong>Form Type:</strong> ${form.form_type === 'assessment' ? 'Assessment' : 'Registration'}</div>${schoolName ? `<div><strong>School:</strong> ${esc(schoolName)}</div>` : ''}${form.due_date ? `<div><strong>Deadline:</strong> ${new Date(form.due_date).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}</div>` : ''}</div>
</div>
<div class="stats-bar">
  <div class="stat-cell"><div class="stat-num">${totalRows}</div><div class="stat-lbl">Total</div></div>
  <div class="stat-cell"><div class="stat-num">${leads.length}</div><div class="stat-lbl">Public Registrations</div></div>
  <div class="stat-cell"><div class="stat-num">${sigs.length}</div><div class="stat-lbl">Portal Signatures</div></div>
  <div class="stat-cell"><div class="stat-num">${leads.filter(l => l.status === 'enrolled').length}</div><div class="stat-lbl">Enrolled</div></div>
  <div class="stat-cell"><div class="stat-num">${leads.filter(l => l.status === 'contacted').length}</div><div class="stat-lbl">Contacted</div></div>
  <div class="stat-cell"><div class="stat-num">${leads.filter(l => (l.response_data as Record<string,unknown>)?.program_category === 'young_innovators').length}</div><div class="stat-lbl">Young Innovators</div></div>
  <div class="stat-cell"><div class="stat-num">${leads.filter(l => (l.response_data as Record<string,unknown>)?.program_category === 'teen_developers').length}</div><div class="stat-lbl">Teen Developers</div></div>
</div>
<div class="wrap"><table>
  <thead><tr>
    <th>#</th><th>Date / Time</th><th>Parent / Guardian</th><th>Child</th><th>Child&apos;s School</th><th>Programme</th>
    ${isAssessment ? '<th>Prior Coding</th><th>Device(s)</th><th>Goal</th><th>Schedule</th>' : ''}
    <th>Status</th><th>Notes</th>
  </tr></thead>
  <tbody>
    ${leadRows}${sigRows}
    ${totalRows === 0 ? '<tr><td colspan="100" style="text-align:center;padding:20px;color:#aaa;font-style:italic;">No responses recorded yet.</td></tr>' : ''}
  </tbody>
</table></div>
<div class="page-footer">
  <span>Rillcod Technologies — <strong>${esc(form.title)}</strong></span>
  <span>Generated ${printed} · ${totalRows} record${totalRows !== 1 ? 's' : ''}</span>
  <span>Confidential — For internal use only</span>
</div>
</body></html>`);
  win.document.close();
}

function hydrateAdditionalLinks(leads: FormLead[]): Record<string, AdditionalLink[]> {
  const hydrated: Record<string, AdditionalLink[]> = {};

  for (const lead of leads) {
    const rd = (lead.response_data ?? {}) as Record<string, unknown>;
    const children = Array.isArray(rd.children) ? rd.children as Array<Record<string, string>> : null;
    if (!children || children.length < 2) continue;

    if (Array.isArray(lead.child_links)) {
      const links = lead.child_links
        .filter((link) => ['approved', 'onboarded'].includes(link.link_status))
        .map((link): AdditionalLink | null => {
          const childIndex = Number(link.child_index);
          const studentId = link.student_portal_user_id;
          if (!Number.isInteger(childIndex) || childIndex < 1 || childIndex >= children.length || !studentId) return null;
          return {
            childIndex,
            studentId,
            studentName: link.student_name
              ? link.student_name
              : children[childIndex]?.name || 'Student',
          };
        })
        .filter((link): link is AdditionalLink => link !== null);
      if (links.length > 0) hydrated[lead.id] = links;
    }
  }

  return hydrated;
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function ResponsesPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { profile } = useAuth();

  const [form, setForm]       = useState<ConsentForm | null>(null);
  const [leads, setLeads]     = useState<FormLead[]>([]);
  const [sigs, setSigs]       = useState<Signatory[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [search, setSearch]             = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [progFilter, setProgFilter]     = useState<string>('all');
  const [schoolFilter, setSchoolFilter] = useState<string>('all');
  const [classFilter, setClassFilter]   = useState<string>('all');
  const [workflowFilter, setWorkflowFilter] = useState<WorkflowFilter>('all');
  const [activeTab, setActiveTab]       = useState<'leads' | 'signed' | 'portal-log'>('leads');

  const [updatingId, setUpdatingId]     = useState<string | null>(null);
  const [creatingPortalId, setCreatingPortalId] = useState<string | null>(null);
  const [creatingPhase, setCreatingPhase] = useState<'parent' | 'students' | null>(null);
  const [deletingPortalId, setDeletingPortalId] = useState<string | null>(null);
  const [resendingPortalId, setResendingPortalId] = useState<string | null>(null);
  const [deletingLeadId, setDeletingLeadId] = useState<string | null>(null);
  const [revertingLeadId, setRevertingLeadId] = useState<string | null>(null);
  const [portalStatus, setPortalStatus] = useState<Record<string, 'created' | 'exists'>>({});
  const [credsModal, setCredsModal] = useState<{
    parentName: string;
    email: string | null;
    password: string | null;
    students: Array<{ name: string; email: string; password: string }>;
    note?: string;
    created?: { parent: boolean; studentNames: string[]; mode?: 'created' | 'resent' };
  } | null>(null);

  // Siblings found on the school roster beyond the child(ren) named on the form.
  // Contact matches are linked automatically; surname-only matches need a human
  // decision, which is what this surfaces.
  const [siblingReview, setSiblingReview] = useState<{
    parentId: string | null;
    parentName: string;
    linked: string[];
    candidates: Array<{ id: string | null; name: string | null; reason: string; matchedToken?: string | null }>;
  } | null>(null);
  const [linkingSiblingId, setLinkingSiblingId] = useState<string | null>(null);

  // Class picker for portal creation — prefer existing classes as suggestions.
  const [classModal, setClassModal] = useState<{
    leadId: string;
    parentName: string;
    parentEmail: string | null;
    childNames: string[];
    parentExists: boolean;
  } | null>(null);
  const [classChoice, setClassChoice] = useState('');
  const [schoolClasses, setSchoolClasses] = useState<{ id: string; name: string }[]>([]);
  const [classesLoading, setClassesLoading] = useState(false);

  // Child link
  const [linkChildLeadId, setLinkChildLeadId]   = useState<string | null>(null);
  const [linkChildIndex, setLinkChildIndex]      = useState(0);
  const [additionalLinks, setAdditionalLinks]    = useState<Record<string, AdditionalLink[]>>({});
  const [studentSearch, setStudentSearch]        = useState('');
  type StudentOpt = { id: string; full_name: string; section_class: string | null; school_name?: string | null; suggested?: boolean; already_linked?: boolean; linked_parent?: string | null };
  const [studentOptions, setStudentOptions]      = useState<StudentOpt[]>([]);
  const [allStudentOptions, setAllStudentOptions] = useState<StudentOpt[]>([]);
  const [studentsLoading, setStudentsLoading]    = useState(false);
  const [linkingStudentId, setLinkingStudentId]  = useState<string | null>(null);
  const activeLinkActions = useRef(new Set<string>());

  // Bulk selection
  const [selected, setSelected]         = useState<Set<string>>(new Set());
  const [bulkUpdating, setBulkUpdating] = useState(false);
  const [bulkStatus, setBulkStatus]     = useState<FormLead['status']>('contacted');

  // Match review
  const [reviewingId, setReviewingId]   = useState<string | null>(null);

  // Export
  const [exporting, setExporting]       = useState(false);

  // Bulk portal
  const [bulkPortalLoading, setBulkPortalLoading] = useState(false);
  const [bulkSendingLogins, setBulkSendingLogins] = useState(false);
  const [bulkPortalResult, setBulkPortalResult] = useState<{ created: number; skipped: number; no_email: number; errors: number } | null>(null);

  // WhatsApp blast
  const [waBlastOpen, setWaBlastOpen] = useState(false);
  const [waMessage, setWaMessage]     = useState('');
  const [waSending, setWaSending]     = useState(false);
  const [waResult, setWaResult]       = useState<{ sent: number; failed: number; total: number } | null>(null);

  // QR download
  const qrSvgWrapperRef = useRef<HTMLDivElement>(null);
  const [downloadingQr, setDownloadingQr] = useState(false);

  // Dedup (admin)
  const [deduping, setDeduping]     = useState(false);
  const [dedupResult, setDedupResult] = useState<{ merged: number; deleted: number } | null>(null);

  const appBase = typeof window !== 'undefined' ? window.location.origin : '';

  const isStaff = ['teacher', 'admin', 'school'].includes(profile?.role ?? '');
  /** The school reads the answers. Accounts, matching, messages and deleting are office work. */
  const canManage = profile?.role === 'admin' || profile?.role === 'teacher';
  const [correcting, setCorrecting] = useState<ChildToCorrect | null>(null);

  // ── Fetch ────────────────────────────────────────────────────────────────

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res  = await fetch(`/api/consent-forms/${id}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(typeof json.error === 'string' ? json.error : `Request failed with status ${res.status}`);
      }
      setForm(json.form ?? null);
      setLeads(json.leads ?? []);
      setSigs(json.data  ?? []);

      setAdditionalLinks(hydrateAdditionalLinks((json.leads ?? []) as FormLead[]));
    } catch (error) {
      console.error('Unable to load consent responses', error);
      setLoadError('We could not load these responses. Your existing information is safe; try again.');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => { load(); }, [load]);

  const refreshLeadState = useCallback(async (leadId: string) => {
    try {
      const res = await fetch(`/api/consent-forms/${id}`, { cache: 'no-store' });
      if (!res.ok) return;
      const json = await res.json();
      const freshLead = ((json.leads ?? []) as FormLead[]).find(lead => lead.id === leadId);
      if (!freshLead) return;

      setLeads(prev => prev.map(lead => lead.id === leadId ? freshLead : lead));
      const freshLinks = hydrateAdditionalLinks([freshLead])[leadId];
      setAdditionalLinks(prev => {
        const next = { ...prev };
        if (freshLinks?.length) next[leadId] = freshLinks;
        else delete next[leadId];
        return next;
      });
    } catch (error) {
      // Keep the successful optimistic action visible if a background refresh fails.
      console.warn('Consent response refreshed in the background with an error', error);
    }
  }, [id]);

  function clearLocalPortalLinks(leadId: string) {
    setPortalStatus(prev => {
      const next = { ...prev };
      delete next[leadId];
      return next;
    });
    setAdditionalLinks(prev => {
      const next = { ...prev };
      delete next[leadId];
      return next;
    });
    setLinkChildLeadId(current => current === leadId ? null : current);
  }

  // ── Lead status update ───────────────────────────────────────────────────

  async function updateStatus(leadId: string, status: FormLead['status']) {
    setUpdatingId(leadId);
    try {
      const res = await fetch(`/api/consent-forms/leads/${leadId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) return;
      setLeads(prev => prev.map(l => l.id === leadId ? { ...l, status } : l));
    } finally {
      setUpdatingId(null);
    }
  }

  // ── Create portal account ────────────────────────────────────────────────

  // Open the class picker (loads existing classes — preferred as suggestions).
  async function openClassPicker(leadId: string, parentName: string) {
    const lead = leads.find(l => l.id === leadId);
    const rd = (lead?.response_data ?? {}) as Record<string, unknown>;
    const childrenArr = Array.isArray(rd.children) ? (rd.children as Array<Record<string, string>>) : null;
    const childNames = childrenArr?.length
      ? childrenArr.map((c, i) => c.name || `Child ${i + 1}`).filter(Boolean)
      : [String(rd.child_name || 'Child')];
    const parentEmail = (lead?.email || (rd.parent_email as string) || null) as string | null;
    const parentExists = !!(lead?.matched_parent_id || portalStatus[leadId] === 'exists' || portalStatus[leadId] === 'created');

    setClassModal({ leadId, parentName, parentEmail, childNames, parentExists });
    setClassChoice('');
    setCreatingPhase(null);
    setClassesLoading(true);
    try {
      const db = createClient();
      const formSchoolId = (form as any)?.school_id as string | undefined;
      let q = db.from('classes').select('id, name, school_id, academic_offering_id, status').order('name');
      if (formSchoolId) q = q.eq('school_id', formSchoolId) as typeof q;
      const { data } = await q;
      const exactOfferingId = form?.academic_offering_id;
      setSchoolClasses((data ?? [])
        .filter((c: any) => !isClosedClass(c))
        .filter((c: any) => !exactOfferingId || c.academic_offering_id === exactOfferingId)
        .map((c: any) => ({ id: c.id, name: c.name })));
    } catch {
      setSchoolClasses([]);
    } finally {
      setClassesLoading(false);
    }
  }

  async function createPortalAccount(
    leadId: string,
    parentName: string,
    options?: { classId?: string; childIndex?: number },
  ) {
    const actionKey = `create:${leadId}`;
    if (activeLinkActions.current.has(actionKey)) return;
    activeLinkActions.current.add(actionKey);
    setCreatingPortalId(leadId);

    const lead = leads.find(l => l.id === leadId);
    const parentAlreadyLinked = !!(lead?.matched_parent_id || portalStatus[leadId]);
    // Student-only create (from link-child modal) vs full parent+student create
    const studentOnly = typeof options?.childIndex === 'number' && parentAlreadyLinked;
    setCreatingPhase(studentOnly || parentAlreadyLinked ? 'students' : 'parent');

    // Advance the UI phase while the request runs so staff see which account type is in focus.
    const phaseTimer = !studentOnly && !parentAlreadyLinked
      ? window.setTimeout(() => setCreatingPhase('students'), 900)
      : null;

    try {
      const { childIndex, ...classOpt } = options ?? {};
      const res = await fetch(`/api/consent-forms/leads/${leadId}/create-portal-account`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...classOpt,
          ...(typeof childIndex === 'number' ? { child_index: childIndex } : {}),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        alert(json.error ?? 'Failed to create account');
        return;
      }
      setClassModal(null);
      setPortalStatus(prev => ({ ...prev, [leadId]: json.alreadyExisted ? 'exists' : 'created' }));
      const students = Array.isArray(json.newStudents)
        ? (json.newStudents as Array<{ name: string; email: string; password?: string }>)
          .filter((s) => s.email && s.password)
          .map((s) => ({ name: s.name, email: s.email, password: String(s.password) }))
        : [];

      const parentCreated = !json.alreadyExisted;
      if (parentCreated && students.length > 0) {
        toast.success(`Parent account + ${students.length} student account(s) created.`);
      } else if (parentCreated) {
        toast.success('Parent account created.');
      } else if (students.length > 0) {
        toast.success(`Student account(s) created: ${students.map((s) => s.name).join(', ')}.`);
      }

      if (!json.alreadyExisted) {
        setLeads(prev => prev.map(l => l.id === leadId ? { ...l, matched_parent_id: json.parentId } : l));
        setCredsModal({
          parentName,
          email: json.email ?? null,
          password: json.tempPassword ?? null,
          students,
          note: 'Credentials were also sent by WhatsApp and email when available.',
          created: { parent: true, studentNames: students.map((s) => s.name), mode: 'created' },
        });
      } else {
        setLeads(prev => prev.map(l => l.id === leadId ? { ...l, matched_parent_id: json.parentId ?? l.matched_parent_id } : l));
        if (students.length > 0) {
          setCredsModal({
            parentName,
            email: json.email ?? null,
            password: null,
            students,
            note: 'Parent account already existed — only new student logins are shown below.',
            created: { parent: false, studentNames: students.map((s) => s.name), mode: 'created' },
          });
        }
      }
      await refreshLeadState(leadId);
      showSiblingOutcome(json, json.parentId ?? lead?.matched_parent_id ?? null, parentName);
    } finally {
      if (phaseTimer) window.clearTimeout(phaseTimer);
      activeLinkActions.current.delete(actionKey);
      setCreatingPortalId(null);
      setCreatingPhase(null);
    }
  }

  // ── Roster siblings ──────────────────────────────────────────────────────
  // A consent form names only the child(ren) written on it. Any other child of the
  // same parent on this school's roster used to stay unlinked, which left their
  // report gated behind "parent setup required" until staff noticed and linked them
  // one at a time. Contact matches are now linked server-side; surname-only matches
  // are shown here because a shared surname is not proof of a family.
  function showSiblingOutcome(json: any, parentId: string | null, parentName: string) {
    const linked: string[] = Array.isArray(json?.siblingsLinked) ? json.siblingsLinked : [];
    const candidates = (Array.isArray(json?.siblingsNeedingReview) ? json.siblingsNeedingReview : [])
      .filter((c: any) => c?.reason === 'surname_only' && c?.id);

    if (linked.length > 0) {
      toast.success(
        linked.length === 1
          ? `Also linked sibling: ${linked[0]}`
          : `Also linked ${linked.length} siblings: ${linked.join(', ')}`,
      );
    }
    if (candidates.length > 0) {
      setSiblingReview({ parentId, parentName, linked, candidates });
    }
  }

  async function linkSiblingToParent(parentId: string, studentPortalId: string, name: string) {
    setLinkingSiblingId(studentPortalId);
    const toastId = toast.loading(`Linking ${name}...`);
    try {
      // parents/manage links the child to the parent WITHOUT claiming they were
      // declared on the consent form — a roster sibling has no lead child slot.
      const res = await fetch('/api/parents/manage', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ parent_id: parentId, student_id: studentPortalId }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json.error ?? `Could not link ${name}`, { id: toastId });
        return;
      }
      toast.success(`Linked ${name} to this parent`, { id: toastId });
      setSiblingReview(prev => prev
        ? { ...prev, candidates: prev.candidates.filter(c => c.id !== studentPortalId) }
        : prev);
    } finally {
      setLinkingSiblingId(null);
    }
  }

  // ── Resend / send login credentials ──────────────────────────────────────
  async function resendCredentials(leadId: string, parentName: string) {
    if (!confirm(`Send login credentials to ${parentName}?\n\nA fresh password is generated for the parent (and their student logins) and delivered by WhatsApp + email.`)) return;
    setResendingPortalId(leadId);
    try {
      const res = await fetch(`/api/consent-forms/leads/${leadId}/create-portal-account`, { method: 'PUT' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) { alert(json.error ?? 'Failed to send credentials'); return; }
      const students = Array.isArray(json.students)
        ? (json.students as Array<{ name: string; email: string; password: string }>)
        : [];
      setCredsModal({
        parentName: json.parentName || parentName,
        email: json.email ?? null,
        password: json.tempPassword ?? null,
        students,
        note: `Fresh passwords sent via ${(json.channels ?? []).join(' + ') || 'no channel'}. Parent and student logins are listed below.`,
        created: {
          parent: !!(json.email && json.tempPassword),
          studentNames: students.map((s) => s.name),
          mode: 'resent',
        },
      });
    } finally {
      setResendingPortalId(null);
    }
  }

  // ── Delete portal account ────────────────────────────────────────────────

  async function deletePortalAccount(leadId: string, parentName: string) {
    if (!confirm(`Remove portal account for ${parentName}? This will permanently delete their login access.`)) return;
    setDeletingPortalId(leadId);
    try {
      const res = await fetch(`/api/consent-forms/leads/${leadId}/create-portal-account`, {
        method: 'DELETE',
      });
      const json = await res.json();
      if (!res.ok) { alert(json.error ?? 'Failed to remove account'); return; }
      setLeads(prev => prev.map(l => l.id === leadId ? { ...l, matched_parent_id: null } : l));
      clearLocalPortalLinks(leadId);
      await refreshLeadState(leadId);
    } finally {
      setDeletingPortalId(null);
    }
  }

  // ── Revert: undo account creation, keep the submission for re-processing ──
  async function revertLead(leadId: string, who: string) {
    if (!confirm(`Undo account creation for ${who}?\n\nThis deletes the parent and student login(s) created from this submission (orphan-aware) and returns the lead to "just submitted" so you can process it again. The submitted response is kept.`)) return;
    setRevertingLeadId(leadId);
    try {
      const res = await fetch(`/api/consent-forms/leads/${leadId}/revert`, { method: 'POST' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) { alert(json.error ?? 'Failed to revert'); return; }
      // Reset the lead in place — back to a fresh, processable submission.
      setLeads(prev => prev.map(l => l.id === leadId ? {
        ...l, matched_student_id: null, matched_parent_id: null, match_candidate_id: null, status: 'new',
      } : l));
      clearLocalPortalLinks(leadId);
      await refreshLeadState(leadId);
    } finally {
      setRevertingLeadId(null);
    }
  }

  // ── Permanent delete: the stronger action — wipes accounts AND the submission ──
  async function deleteLead(leadId: string, who: string) {
    if (!confirm(`PERMANENTLY delete this lead (${who})?\n\nThis erases the submitted response AND hard-deletes every account uniquely created from it (parent + student logins). Shared records are kept. This cannot be undone.\n\nTo only undo the account creation and keep the submission, use "Revert" instead.`)) return;
    setDeletingLeadId(leadId);
    try {
      const res = await fetch(`/api/consent-forms/leads/${leadId}`, { method: 'DELETE' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) { alert(json.error ?? 'Failed to delete lead'); return; }
      setLeads(prev => prev.filter(l => l.id !== leadId));
      setSelected(prev => { const next = new Set(prev); next.delete(leadId); return next; });
      clearLocalPortalLinks(leadId);
    } finally {
      setDeletingLeadId(null);
    }
  }

  // ── Link child to parent portal account ─────────────────────────────────

  async function openLinkChild(leadId: string, _childName: string, childIndex = 0) {
    setLinkChildLeadId(leadId);
    setLinkChildIndex(childIndex);
    setStudentSearch('');
    setStudentsLoading(true);
    setStudentOptions([]);
    setAllStudentOptions([]);
    try {
      // Lead-scoped, name-ranked candidates (correct school, best matches first).
      const res  = await fetch(`/api/consent-forms/leads/${leadId}/match-students?child_index=${childIndex}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json.error ?? 'Could not load students for linking');
        return;
      }
      const all = (json.students ?? []) as StudentOpt[];
      setAllStudentOptions(all);
      setStudentOptions(all);
    } catch {
      toast.error('Could not load students for linking');
    } finally {
      setStudentsLoading(false);
    }
  }

  function filterStudentOptions(q: string) {
    const lower = q.trim().toLowerCase();
    setStudentSearch(q);
    setStudentOptions(lower ? allStudentOptions.filter(s => s.full_name.toLowerCase().includes(lower)) : allStudentOptions);
  }

  async function linkStudentToParent(leadId: string, studentPortalId: string) {
    const thisChildIndex = linkChildIndex;
    const actionKey = `${leadId}:${thisChildIndex}`;
    const option = studentOptions.find(s => s.id === studentPortalId);
    if (option?.already_linked) {
      toast.error('Unlink this student from their current parent before linking them here.');
      return;
    }
    if (activeLinkActions.current.has(actionKey)) return;
    activeLinkActions.current.add(actionKey);
    setLinkingStudentId(studentPortalId);
    const studentName = option?.full_name ?? '';
    const toastId = toast.loading(`Linking ${studentName} to parent portal account...`);
    try {
      const res = await fetch(`/api/consent-forms/leads/${leadId}/create-portal-account`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ student_portal_id: studentPortalId, child_index: thisChildIndex }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json.error ?? 'Failed to link student', { id: toastId });
        return;
      }
      if (thisChildIndex === 0) {
        // matched_student_id references portal_users.id, never the students row id.
        setLeads(prev => prev.map(l => l.id === leadId
          ? { ...l, matched_student_id: json.student_portal_id ?? studentPortalId }
          : l));
      } else {
        setAdditionalLinks(prev => ({
          ...prev,
          [leadId]: [...(prev[leadId] ?? []).filter(l => l.childIndex !== thisChildIndex),
                     { childIndex: thisChildIndex, studentId: json.student_portal_id ?? studentPortalId, studentName }],
        }));
      }
      await refreshLeadState(leadId);
      toast.success(`Linked ${studentName} to parent portal account!`, { id: toastId });
      setLinkChildLeadId(null);
      const linkedLead = leads.find(l => l.id === leadId);
      showSiblingOutcome(
        json,
        linkedLead?.matched_parent_id ?? null,
        ((linkedLead?.response_data ?? {}) as Record<string, string>).parent_name || 'this parent',
      );
    } catch (err: any) {
      toast.error(err.message ?? 'An error occurred while linking child', { id: toastId });
    } finally {
      activeLinkActions.current.delete(actionKey);
      setLinkingStudentId(null);
    }
  }

  // ── Bulk status update ───────────────────────────────────────────────────

  async function applyBulkStatus() {
    if (selected.size === 0) return;
    setBulkUpdating(true);
    try {
      const res = await fetch('/api/consent-forms/leads/bulk-status', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ leadIds: [...selected], status: bulkStatus }),
      });
      if (!res.ok) return;
      setLeads(prev => prev.map(l => selected.has(l.id) ? { ...l, status: bulkStatus } : l));
      setSelected(new Set());
    } finally {
      setBulkUpdating(false);
    }
  }

  // ── Bulk portal creation ─────────────────────────────────────────────────
  async function bulkCreatePortals() {
    const ids = [...selected];
    if (ids.length === 0) return;
    setBulkPortalLoading(true);
    setBulkPortalResult(null);
    try {
      const res = await fetch('/api/consent-forms/leads/bulk-portals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // Silent: create accounts without blasting credentials — staff send them later with
        // "Send logins" (accounts show "⚠ Not sent" until then).
        body: JSON.stringify({ leadIds: ids, silent: true }),
      });
      const json = await res.json();
      setBulkPortalResult(json);
      await load();
    } catch { /* non-fatal */ } finally {
      setBulkPortalLoading(false);
    }
  }

  // ── Bulk send login credentials ──────────────────────────────────────────
  async function bulkSendLogins() {
    const targets = leads.filter(l => selected.has(l.id) && l.matched_parent_id);
    if (targets.length === 0) { alert('Select responses that already have a portal account.'); return; }
    if (!confirm(`Send login credentials to ${targets.length} parent(s)? A fresh password is generated and delivered by WhatsApp + email.`)) return;
    setBulkSendingLogins(true);
    let sent = 0, failed = 0;
    try {
      for (const l of targets) {
        try {
          const res = await fetch(`/api/consent-forms/leads/${l.id}/create-portal-account`, { method: 'PUT' });
          if (res.ok) sent++; else failed++;
        } catch { failed++; }
      }
      await load();
      alert(`Login credentials sent to ${sent} parent(s)${failed ? `, ${failed} failed` : ''}.`);
    } finally {
      setBulkSendingLogins(false);
    }
  }

  // ── Bulk WhatsApp blast ───────────────────────────────────────────────────
  async function sendBulkWhatsApp() {
    const ids = [...selected];
    if (ids.length === 0 || !waMessage.trim()) return;
    setWaSending(true);
    setWaResult(null);
    try {
      const res = await fetch('/api/consent-forms/leads/bulk-whatsapp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ leadIds: ids, message: waMessage }),
      });
      const json = await res.json();
      setWaResult(json);
      setWaBlastOpen(false);
      setWaMessage('');
    } catch { /* non-fatal */ } finally {
      setWaSending(false);
    }
  }

  // ── Branded QR PNG download ───────────────────────────────────────────────
  async function downloadBrandedQr() {
    if (!form) return;
    const publicUrl = consentAccessUrl(appBase, form.access_code);
    setDownloadingQr(true);
    try {
      await downloadQrCard(
        publicUrl,
        form.schools?.name ?? 'Rillcod Technologies',
        form.title,
        `qr-${form.title.replace(/[^a-z0-9]/gi, '-').toLowerCase()}.png`,
        {
          accessCode: form.access_code,
          actionLabel: form.form_type === 'assessment' ? 'START ASSESSMENT' : form.form_type === 'registration' ? 'REGISTER' : 'OPEN FORM',
        },
      );
    } catch { /* non-fatal */ } finally {
      setDownloadingQr(false);
    }
  }

  // ── Smart lead score ──────────────────────────────────────────────────────
  function leadScore(lead: FormLead): { label: 'Hot' | 'Warm' | 'Cold'; tone: string } {
    if (lead.status === 'enrolled') return { label: 'Hot', tone: 'text-emerald-700 dark:text-emerald-400' };
    if (lead.status === 'lost')     return { label: 'Cold', tone: 'text-muted-foreground' };
    const rd = (lead.response_data ?? {}) as Record<string, string>;
    let score = 0;
    if (rd.parent_email || lead.email) score += 1;
    if (rd.parent_whatsapp) score += 1;
    if (lead.match_confidence === 'high') score += 3;
    else if (lead.match_confidence === 'medium') score += 1;
    if (lead.matched_parent_id) score += 2;
    if (lead.matched_student_id) score += 1;
    if (lead.status === 'contacted') score += 1;
    if (score >= 5) return { label: 'Hot',  tone: 'text-emerald-700 dark:text-emerald-400' };
    if (score >= 2) return { label: 'Warm', tone: 'text-amber-700 dark:text-amber-400' };
    return { label: 'Cold', tone: 'text-blue-700 dark:text-blue-400' };
  }

  // ── Programme suggestion by age ───────────────────────────────────────────
  function suggestProg(age: string | undefined): string | null {
    const n = parseInt(age ?? '', 10);
    if (isNaN(n)) return null;
    if (n >= 5  && n <= 10) return 'Young Innovators';
    if (n >= 11 && n <= 19) return 'Teen Developers';
    return null;
  }

  // ── CRM dedup (admin) ─────────────────────────────────────────────────────
  async function runDedup() {
    if (!confirm('Scan and merge duplicate CRM contacts? This cannot be undone.')) return;
    setDeduping(true);
    setDedupResult(null);
    try {
      const res = await fetch('/api/crm/dedup', { method: 'POST' });
      const json = await res.json();
      setDedupResult(json);
    } catch { /* non-fatal */ } finally {
      setDeduping(false);
    }
  }

  function toggleSelect(leadId: string) {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(leadId)) next.delete(leadId); else next.add(leadId);
      return next;
    });
  }

  function toggleSelectAll() {
    if (selected.size === filteredLeads.length) {
      setSelected(new Set());
    } else {
      setSelected(new Set(filteredLeads.map(l => l.id)));
    }
  }

  // ── Match review ─────────────────────────────────────────────────────────

  async function reviewLead(leadId: string, action: 'approve' | 'reject') {
    setReviewingId(leadId);
    try {
      const res = await fetch(`/api/consent-forms/leads/${leadId}/review`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      const json = await res.json();
      if (!res.ok) { alert(json.error ?? 'Failed to update — please try again'); return; }
      setLeads(prev => prev.map(l => l.id === leadId ? {
        ...l,
        match_status:       json.status,
        matched_student_id: json.matched_student_id ?? l.matched_student_id,
        matched_parent_id:  json.matched_parent_id  ?? l.matched_parent_id,
        match_candidate:    action === 'reject' ? null : l.match_candidate,
      } : l));
    } finally {
      setReviewingId(null);
    }
  }

  // ── Export CSV ───────────────────────────────────────────────────────────

  async function exportCsv() {
    setExporting(true);
    try {
      const params = statusFilter !== 'all' ? `?status=${statusFilter}` : '';
      const res = await fetch(`/api/consent-forms/${id}/leads/export${params}`);
      if (!res.ok) return;
      const blob = await res.blob();
      const url  = URL.createObjectURL(blob);
      const a    = document.createElement('a');
      a.href = url;
      a.download = res.headers.get('content-disposition')?.match(/filename="([^"]+)"/)?.[1] ?? 'leads.csv';
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setExporting(false);
    }
  }

  // ── Derived filter options ───────────────────────────────────────────────

  const uniqueSchools = useMemo(() => {
    const s = new Set<string>();
    leads.forEach(l => { const v = l.child_current_school || (l.response_data as Record<string,string>)?.child_current_school; if (v?.trim()) s.add(v.trim()); });
    return [...s].sort();
  }, [leads]);

  const uniqueClasses = useMemo(() => {
    const s = new Set<string>();
    leads.forEach(l => { const v = (l.response_data as Record<string,string>)?.child_class; if (v?.trim()) s.add(v.trim()); });
    sigs.forEach(s2 => { const v = (s2.response_data as Record<string,string>)?.child_class; if (v?.trim()) s.add(v.trim()); });
    return [...s].sort();
  }, [leads, sigs]);

  // ── Filtered views ───────────────────────────────────────────────────────

  const filteredLeads = useMemo(() => {
    const q = search.toLowerCase();
    const formHasFixedSchool = Boolean(form?.schools?.name);
    return leads.filter(lead => {
      const rd  = lead.response_data as Record<string, string>;
      const workflow = getLeadWorkflowState(lead);
      const siblingNamesInLead = Array.isArray((lead.response_data as Record<string, unknown>)?.children)
        ? ((lead.response_data as Record<string, unknown>).children as Array<{ name?: string }>)
            .map(c => String(c?.name ?? '').toLowerCase())
            .join(' ')
        : '';
      const matchSearch = !q
        || (rd.parent_name ?? '').toLowerCase().includes(q)
        || (rd.child_name  ?? '').toLowerCase().includes(q)
        || siblingNamesInLead.includes(q)
        || (lead.email     ?? '').toLowerCase().includes(q)
        || (rd.parent_email ?? '').toLowerCase().includes(q)
        || (rd.parent_whatsapp ?? '').includes(q);
      const matchStatus = statusFilter === 'all' || lead.status === statusFilter;
      const matchProg   = progFilter   === 'all' || (rd.program_category ?? '') === progFilter;
      const matchSchool = formHasFixedSchool || schoolFilter === 'all' || (lead.child_current_school ?? rd.child_current_school ?? '') === schoolFilter;
      const matchClass  = classFilter  === 'all' || (rd.child_class ?? '') === classFilter;
      const matchWorkflow = workflowFilter === 'all'
        || (workflowFilter === 'needs_action' ? workflow.key !== 'complete' : workflow.key === workflowFilter);
      return matchSearch && matchStatus && matchProg && matchSchool && matchClass && matchWorkflow;
    }).sort((a, b) => {
      const priority = getLeadWorkflowState(a).rank - getLeadWorkflowState(b).rank;
      return priority || b.submitted_at.localeCompare(a.submitted_at);
    });
  }, [leads, search, statusFilter, progFilter, schoolFilter, classFilter, workflowFilter, form?.schools?.name]);

  const filteredSigs = useMemo(() => {
    const q = search.toLowerCase();
    return sigs.filter(s => {
      const rd = (s.response_data ?? {}) as Record<string, string>;
      const matchSearch = !q
        || (s.portal_users?.full_name ?? '').toLowerCase().includes(q)
        || (s.portal_users?.email     ?? '').toLowerCase().includes(q);
      const matchClass = classFilter === 'all' || (rd.child_class ?? '') === classFilter;
      return matchSearch && matchClass;
    });
  }, [sigs, search, classFilter]);

  // ── Stats ────────────────────────────────────────────────────────────────

  const enrolled   = leads.filter(l => l.status === 'enrolled').length;
  const contacted  = leads.filter(l => l.status === 'contacted').length;
  const youngCount = leads.filter(l => (l.response_data as Record<string,unknown>)?.program_category === 'young_innovators').length;
  const teenCount  = leads.filter(l => (l.response_data as Record<string,unknown>)?.program_category === 'teen_developers').length;

  function openLeadQueue(status: 'all' | FormLead['status']) {
    setActiveTab('leads');
    setStatusFilter(status);
    setWorkflowFilter('all');
    setSearch('');
    setProgFilter('all');
    setSchoolFilter('all');
    setClassFilter('all');
  }

  function openPortalLog() {
    setActiveTab('portal-log');
    setSearch('');
    setClassFilter('all');
  }

  // ── Guard ────────────────────────────────────────────────────────────────

  if (!isStaff && !loading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center mobile-page-root">
        <p className="text-muted-foreground">Access denied.</p>
      </div>
    );
  }

  // Shared portal / child action panel (desktop table + mobile cards)
  const renderLeadActions = (lead: FormLead) => {
    const rd = lead.response_data as Record<string, string>;
    const waNum = rd.parent_whatsapp?.replace(/\D/g, '');
    const parentName = rd.parent_name || 'Parent/Guardian';
    const hasEmail = !!(lead.email || rd.parent_email);
    const ps = portalStatus[lead.id];
    const hasAccount = ps === 'created' || ps === 'exists' || !!lead.matched_parent_id;
    const credsSent = Array.isArray(rd.portal_credentials_sent) && rd.portal_credentials_sent.length > 0;

    const childrenArr = Array.isArray(rd.children)
      ? (rd.children as Array<Record<string, string>>)
      : null;
    const childCount = childrenArr ? childrenArr.length : 1;
    const primaryLink = (lead.child_links ?? []).find((link) =>
      link.child_index === 0 && ['approved', 'onboarded'].includes(link.link_status),
    );
    const anyApprovedLink = (lead.child_links ?? []).find((link) =>
      ['approved', 'onboarded'].includes(link.link_status),
    );
    const primaryLinked = childCount === 1
      ? (!!lead.matched_student_id || !!primaryLink || !!anyApprovedLink)
      : (!!lead.matched_student_id || !!primaryLink);
    const primaryName = primaryLink?.student_name
      ?? lead.match_candidate?.full_name
      ?? rd.child_name
      ?? 'Child';
    const childRows = childCount === 1
      ? [{
          key: 0,
          name: String(primaryName),
          linked: primaryLinked,
          openName: childrenArr?.[0]?.name || rd.child_name || '',
        }]
      : childrenArr!.map((child, ci) => {
          const activeLink = (lead.child_links ?? []).find((link) =>
            link.child_index === ci && ['approved', 'onboarded'].includes(link.link_status),
          );
          const linked = ci === 0
            ? primaryLinked
            : !!(additionalLinks[lead.id] ?? []).find(l => l.childIndex === ci) || !!activeLink;
          const name = ci === 0
            ? (primaryName || child.name)
            : (activeLink?.student_name
              ?? (additionalLinks[lead.id] ?? []).find(l => l.childIndex === ci)?.studentName
              ?? child.name);
          return {
            key: ci,
            name: String(name || `Child ${ci + 1}`),
            linked,
            openName: child.name || '',
          };
        });

    // A school reads the replies. Writing to families and changing records is for staff.
    if (!canManage) {
      return form ? (
        <button onClick={() => printFilledForm(form, lead, appBase)} className={btnQuietMuted} title="Print submission">
          <PrinterIcon className="w-3.5 h-3.5" />
          Print
        </button>
      ) : null;
    }

    return (
      <div className="flex flex-col items-stretch gap-3 text-left">
        <div className="flex flex-wrap items-center gap-2">
          {waNum && (
            <a href={`https://wa.me/${waNum}`} target="_blank" rel="noopener noreferrer"
              className={btnQuietMuted}
              title="WhatsApp">
              WhatsApp
            </a>
          )}
          {hasEmail && (
            <a href={`mailto:${lead.email ?? rd.parent_email}`}
              className={btnQuietMuted}
              title="Email">
              Email
            </a>
          )}
          {form && (
            <button
              onClick={() => printFilledForm(form, lead, appBase)}
              className={btnQuietMuted}
              title="Print submission"
            >
              <PrinterIcon className="w-3.5 h-3.5" />
              Print
            </button>
          )}
          {childRows.filter((row) => !row.linked).map((row) => {
            const wrote = childrenArr?.[row.key] ?? {};
            const first = row.key === 0;
            return (
              <button
                key={`correct-${row.key}`}
                onClick={() => setCorrecting({
                  leadId: lead.id, childIndex: row.key, parentName, name: row.openName,
                  gender: String(wrote.gender ?? (first ? rd.child_gender : '') ?? ''),
                  grade: String(wrote.class ?? (first ? rd.child_class : '') ?? ''),
                  age: String(wrote.age ?? (first ? rd.child_age : '') ?? ''),
                })}
                className={btnQuietMuted}
                title="Correct the name, gender, class or age"
              >
                {childRows.length > 1 ? `Correct ${row.openName.split(' ')[0] || `child ${row.key + 1}`}` : 'Correct child'}
              </button>
            );
          })}
        </div>

        {hasEmail && (
          hasAccount ? (
            <div className="space-y-1.5 border-t border-border/60 pt-2">
              <div>
                <p className={metaLabel}>Parent portal</p>
                <p className={`${metaOk} mt-0.5`}>Linked</p>
                <p className={`mt-0.5 ${credsSent ? metaOk : metaWarn}`}>
                  {credsSent ? 'Login sent' : 'Login not sent'}
                </p>
                {(lead.email || rd.parent_email) && (
                  <p className="mt-1 text-[11px] font-mono text-muted-foreground break-all">
                    {lead.email ?? rd.parent_email}
                  </p>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  disabled={resendingPortalId === lead.id}
                  onClick={() => resendCredentials(lead.id, parentName)}
                  className={btnQuiet}
                  title="Send or resend login credentials"
                >
                  {resendingPortalId === lead.id ? 'Sending…' : 'Send login'}
                </button>
                <button
                  disabled={deletingPortalId === lead.id}
                  onClick={() => deletePortalAccount(lead.id, parentName)}
                  className={btnQuietDanger}
                  title="Remove portal account"
                >
                  {deletingPortalId === lead.id ? 'Removing…' : 'Remove'}
                </button>
              </div>
            </div>
          ) : (
            <div className="border-t border-border/60 pt-2">
              <p className={metaLabel}>Portal accounts</p>
              <button
                disabled={creatingPortalId === lead.id}
                onClick={() => openClassPicker(lead.id, parentName)}
                className={`${btnQuiet} mt-1.5`}
                title="Create parent and student portal accounts"
              >
                {creatingPortalId === lead.id
                  ? (creatingPhase === 'students' ? 'Creating student…' : 'Creating parent…')
                  : 'Create parent + student'}
              </button>
            </div>
          )
        )}

        {!hasEmail && (
          <div className="rounded-lg border border-rose-500/25 bg-rose-500/5 px-3 py-2">
            <p className={metaWarn}>Parent email required</p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">Portal setup is paused until a valid email is added. You can still contact the parent by phone or WhatsApp.</p>
          </div>
        )}

        {lead.matched_parent_id && (
          <div className="space-y-1.5 border-t border-border/60 pt-2">
            <p className={metaLabel}>{childCount > 1 ? 'Children' : 'Child'}</p>
            {childRows.map((row) => (
              <div key={row.key} className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className={`${metaValue} truncate`}>{row.name}</p>
                  <p className={row.linked ? metaOk : metaWarn}>
                    {row.linked ? 'Linked' : 'Not linked'}
                  </p>
                </div>
                {!row.linked && (
                  <button
                    onClick={() => openLinkChild(lead.id, row.openName, row.key)}
                    className={btnQuiet}
                    title={`Link ${row.name} to a student record`}
                  >
                    Link
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-wrap gap-1 border-t border-border/60 pt-2">
          {(lead.matched_parent_id || lead.matched_student_id) && (
            <button
              disabled={revertingLeadId === lead.id}
              onClick={() => revertLead(lead.id, rd.parent_name || rd.child_name || lead.email || 'this lead')}
              className={btnQuietMuted}
              title="Undo account creation but keep the submission"
            >
              {revertingLeadId === lead.id ? 'Reverting…' : 'Revert'}
            </button>
          )}
          <button
            disabled={deletingLeadId === lead.id}
            onClick={() => deleteLead(lead.id, rd.parent_name || rd.child_name || lead.email || 'this lead')}
            className={btnQuietDanger}
            title="Permanently delete this submission and related accounts"
          >
            {deletingLeadId === lead.id ? 'Deleting…' : 'Delete'}
          </button>
        </div>
      </div>
    );
  };

  // ── Render ───────────────────────────────────────────────────────────────

  return (
    <div className="min-h-screen bg-background text-foreground mobile-page-root">
      <div className="max-w-7xl mx-auto px-3 sm:px-4 py-6 sm:py-8 space-y-5 sm:space-y-6 sm:pb-8">

        {/* Header */}
        <div className="relative overflow-hidden border border-border/80 bg-card/90 backdrop-blur-2xl rounded-3xl p-6 sm:p-8 shadow-xl mb-6">
          <div className="absolute -right-32 -top-32 w-96 h-96 bg-primary/10 rounded-full blur-[120px] pointer-events-none" />
          <div className="relative z-10 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex items-start gap-4 min-w-0 flex-1">
              <button
                onClick={() => router.push('/dashboard/consent-forms')}
                className="mt-0.5 p-2.5 bg-muted/60 border border-border/80 rounded-xl text-muted-foreground hover:text-foreground hover:border-primary/40 active:scale-95 transition-all shrink-0"
                title="Back to Consent Forms"
              >
                <ArrowLeftIcon className="w-4 h-4" />
              </button>
              <div className="flex-1 min-w-0">
                <span className="inline-block px-3 py-1 bg-brand-red-accent text-white text-[10px] font-semibold tracking-wide rounded-full shadow-sm mb-2">
                  Form response workspace
                </span>
                {loading ? (
                  <div className="h-7 w-48 sm:w-64 bg-muted animate-pulse rounded-md" />
                ) : (
                  <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground leading-tight">{form?.title ?? 'Responses'}</h1>
                )}
                {form && (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-2 text-xs font-medium text-muted-foreground">
                    {form.schools?.name && <span className="font-bold text-foreground">{form.schools.name}</span>}
                    {form.form_type !== 'general' && (
                      <span className="bg-primary/10 border border-primary/20 text-primary text-[9px] font-black uppercase tracking-widest px-2 py-0.5 rounded-full">
                        {form.form_type === 'assessment' ? 'Assessment' : 'Registration'}
                      </span>
                    )}
                    {form.due_date && (
                      <span>
                        Due {new Date(form.due_date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
                      </span>
                    )}
                    <span className="font-mono font-semibold text-primary" title="Parents can type this at rillcod.com/consent">
                      {form.access_code}
                    </span>
                    {form.is_public && <span className="text-emerald-600 dark:text-emerald-400 font-bold">Public Form</span>}
                  </div>
                )}
              </div>
            </div>
          <div className="flex flex-wrap items-center gap-2 sm:justify-end shrink-0 w-full sm:w-auto pl-11 sm:pl-0">
            <button
              onClick={load}
              className={btnSecondary}
              title="Refresh"
            >
              <ArrowPathIcon className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            {form && (
              <>
                <button
                  onClick={exportCsv}
                  disabled={exporting}
                  className={btnSecondary}
                  title="Download leads as CSV"
                >
                  <ArrowDownTrayIcon className="w-3.5 h-3.5" />
                  {exporting ? 'Exporting…' : <span>Export</span>}
                </button>
                <details className="group w-full sm:w-auto rounded-xl border border-border bg-background/80">
                  <summary className="cursor-pointer list-none px-3 py-2.5 text-xs font-semibold text-foreground flex items-center justify-between gap-3 [&::-webkit-details-marker]:hidden">
                    <span>More tools</span>
                    <span className="text-muted-foreground group-open:rotate-180 transition-transform">▾</span>
                  </summary>
                  <div className="grid grid-cols-2 gap-2 border-t border-border p-2 sm:min-w-64">
                    <button
                      onClick={() => printDataSheet(form, leads, sigs, appBase)}
                      className={btnSecondary}
                      title="Print data sheet"
                    >
                      <PrinterIcon className="w-3.5 h-3.5" />
                      Data sheet
                    </button>
                    <button
                      onClick={downloadBrandedQr}
                      disabled={downloadingQr || !form}
                      className={btnSecondary}
                      title="Download branded QR code for this form"
                    >
                      {downloadingQr ? 'Preparing…' : 'QR code'}
                    </button>
                    {profile?.role === 'admin' && (
                      <button
                        onClick={runDedup}
                        disabled={deduping}
                        className={`${btnSecondary} col-span-2`}
                        title="Merge duplicate contacts"
                      >
                        {deduping ? 'Checking contacts…' : 'Merge duplicate contacts'}
                      </button>
                    )}
                  </div>
                </details>
              </>
            )}
            {dedupResult && (
              <span className="text-xs text-emerald-700 dark:text-emerald-400">{dedupResult.merged} duplicate contact{dedupResult.merged === 1 ? '' : 's'} merged</span>
            )}
          </div>
        </div>
      </div>

        {loadError && (
          <div role="alert" className="flex flex-col gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-foreground">Responses are temporarily unavailable</p>
              <p className="mt-0.5 text-xs text-muted-foreground">{loadError}</p>
            </div>
            <button onClick={load} className={btnSecondary}>Try again</button>
          </div>
        )}

        {/* Stats + Funnel */}
        {!loading && leads.length > 0 && (() => {
          const total     = leads.length;
          const newCount  = leads.filter(l => l.status === 'new').length;
          const contacted2 = leads.filter(l => l.status === 'contacted').length;
          const enrolled2  = leads.filter(l => l.status === 'enrolled').length;
          const lost2      = leads.filter(l => l.status === 'lost').length;
          const convRate   = total > 0 ? Math.round((enrolled2 / total) * 100) : 0;
          const hasPortal  = leads.filter(l => l.matched_parent_id).length;
          return (
            <div className="space-y-3">
              {/* Stat tiles */}
              <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-7 gap-2 sm:gap-3">
                {[
                  { label: 'Total',     value: total,      cls: 'text-foreground', action: () => openLeadQueue('all'), active: activeTab === 'leads' && statusFilter === 'all' },
                  { label: 'New',       value: newCount,   cls: 'text-amber-600 dark:text-amber-400', action: () => openLeadQueue('new'), active: activeTab === 'leads' && statusFilter === 'new' },
                  { label: 'Contacted', value: contacted2, cls: 'text-blue-600 dark:text-blue-400', action: () => openLeadQueue('contacted'), active: activeTab === 'leads' && statusFilter === 'contacted' },
                  { label: 'Enrolled',  value: enrolled2,  cls: 'text-emerald-600 dark:text-emerald-400', action: () => openLeadQueue('enrolled'), active: activeTab === 'leads' && statusFilter === 'enrolled' },
                  { label: 'Lost',      value: lost2,      cls: 'text-muted-foreground', action: () => openLeadQueue('lost'), active: activeTab === 'leads' && statusFilter === 'lost' },
                  { label: 'Portals',   value: hasPortal,  cls: 'text-primary', action: openPortalLog, active: activeTab === 'portal-log' },
                  { label: 'Conv. %',   value: `${convRate}%`, cls: convRate >= 30 ? 'text-emerald-600 dark:text-emerald-400' : convRate >= 10 ? 'text-amber-600 dark:text-amber-400' : 'text-rose-600 dark:text-rose-400', action: () => openLeadQueue('enrolled'), active: false },
                ].map(s => (
                  <button
                    type="button"
                    key={s.label}
                    onClick={s.action}
                    aria-label={`${s.label}: ${s.value}. Open matching contacts`}
                    className={`bg-card border rounded-lg sm:rounded-xl px-2 py-2.5 sm:p-3 text-center transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-sm focus:outline-none focus:ring-2 focus:ring-primary/30 ${s.active ? 'border-primary/50 ring-1 ring-primary/20' : 'border-border'}`}
                  >
                    <p className={`text-lg sm:text-xl font-semibold tabular-nums ${s.cls}`}>{s.value}</p>
                    <p className="text-[9px] font-medium text-muted-foreground uppercase tracking-wider mt-0.5 leading-tight">{s.label}</p>
                  </button>
                ))}
              </div>
              {/* Conversion funnel — desktop only */}
              <div className="hidden sm:block bg-card/90 backdrop-blur-2xl border border-border/80 rounded-3xl p-4 sm:p-6 shadow-xl">
                <p className="text-[9px] font-medium text-muted-foreground uppercase tracking-wider mb-3">Conversion funnel</p>
                <div className="flex items-end gap-1 h-10">
                  {[
                    { label: 'New',       n: newCount,   color: 'bg-amber-500' },
                    { label: 'Contacted', n: contacted2, color: 'bg-blue-500' },
                    { label: 'Enrolled',  n: enrolled2,  color: 'bg-emerald-500' },
                    { label: 'Lost',      n: lost2,      color: 'bg-zinc-500' },
                  ].map(({ label, n, color }) => (
                    <div key={label} className="flex-1 flex flex-col items-center gap-1">
                      <span className="text-[9px] font-medium text-muted-foreground tabular-nums">{n}</span>
                      <div
                        className={`w-full rounded-t ${color}`}
                        style={{ height: total > 0 ? `${Math.max(4, Math.round((n / total) * 36))}px` : '4px' }}
                      />
                      <span className="text-[8px] text-muted-foreground">{label}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          );
        })()}

        {/* Bulk portal result banner */}
        {bulkPortalResult && (
          <div className="flex items-center gap-3 px-4 py-2.5 bg-muted/40 border border-border rounded-md text-sm">
            <span className="font-medium text-foreground">Portal accounts</span>
            <span className="text-muted-foreground">
              {bulkPortalResult.created} created · {bulkPortalResult.skipped} skipped · {bulkPortalResult.no_email} no email · {bulkPortalResult.errors} errors
            </span>
            <button onClick={() => setBulkPortalResult(null)} className="ml-auto text-muted-foreground hover:text-foreground text-xs">Dismiss</button>
          </div>
        )}

        {/* Tabs */}
        {(() => {
          const portalLogLeads = leads.filter(l => !!(l.response_data as Record<string, unknown>)?.portal_created_at);
          return (
            <div className="flex gap-1 p-1 bg-muted rounded-lg w-full overflow-x-auto">
              <button
                onClick={() => setActiveTab('leads')}
                className={`flex-1 sm:flex-none px-3 py-2.5 min-h-11 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${activeTab === 'leads' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
              >
                Registrations ({leads.length})
              </button>
              <button
                onClick={() => setActiveTab('signed')}
                className={`flex-1 sm:flex-none px-3 py-2.5 min-h-11 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${activeTab === 'signed' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
              >
                Signatures ({sigs.length})
              </button>
              <button
                onClick={() => setActiveTab('portal-log')}
                className={`flex-1 sm:flex-none px-3 py-2.5 min-h-11 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${activeTab === 'portal-log' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
              >
                Portal log{portalLogLeads.length > 0 ? ` (${portalLogLeads.length})` : ''}
              </button>
            </div>
          );
        })()}

        {/* Filters */}
        <div className="rounded-xl border border-border bg-card p-3 sm:p-4 space-y-3">
          <div className="relative w-full">
            <MagnifyingGlassIcon className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
            <input aria-label="Search consent responses"
              type="search"
              placeholder="Search by name, email, phone…"
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="w-full bg-background border border-border text-foreground pl-9 pr-4 py-2.5 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-colors"
            />
          </div>

          <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2 items-center">
            {activeTab === 'leads' && (
              <>
                <select
                  value={workflowFilter}
                  onChange={e => setWorkflowFilter(e.target.value as WorkflowFilter)}
                  className="w-full sm:w-auto bg-background border border-border text-foreground text-xs font-medium px-3 py-2.5 rounded-lg focus:outline-none focus:border-primary transition-colors"
                  aria-label="Filter by next step"
                >
                  <option value="all">All work</option>
                  <option value="needs_action">Needs action</option>
                  <option value="review">Review matches</option>
                  <option value="contact_details">Contact details needed</option>
                  <option value="create_portal">Set up portals</option>
                  <option value="link_child">Link children</option>
                  <option value="send_login">Send logins</option>
                  <option value="complete">Ready</option>
                </select>
                <select
                  value={statusFilter}
                  onChange={e => setStatusFilter(e.target.value)}
                  className="w-full sm:w-auto bg-background border border-border text-foreground text-xs font-medium px-3 py-2.5 rounded-lg focus:outline-none focus:border-primary transition-colors"
                >
                  <option value="all">All Status</option>
                  <option value="new">New</option>
                  <option value="contacted">Contacted</option>
                  <option value="enrolled">Enrolled</option>
                  <option value="lost">Lost</option>
                </select>
                <select
                  value={progFilter}
                  onChange={e => setProgFilter(e.target.value)}
                  className="w-full sm:w-auto bg-background border border-border text-foreground text-xs font-medium px-3 py-2.5 rounded-lg focus:outline-none focus:border-primary transition-colors"
                >
                  <option value="all">All Programmes</option>
                  <option value="young_innovators">Young Innovators</option>
                  <option value="teen_developers">Teen Developers</option>
                </select>
                {!form?.schools?.name && uniqueSchools.length > 1 && (
                  <select
                    value={schoolFilter}
                    onChange={e => setSchoolFilter(e.target.value)}
                    className="w-full sm:w-auto col-span-2 sm:col-auto bg-background border border-border text-foreground text-xs font-medium px-3 py-2.5 rounded-lg focus:outline-none focus:border-primary transition-colors"
                  >
                    <option value="all">All Schools</option>
                    {uniqueSchools.map(s => <option key={s} value={s}>{s}</option>)}
                  </select>
                )}
              </>
            )}

            {uniqueClasses.length > 0 && (
              <select
                value={classFilter}
                onChange={e => setClassFilter(e.target.value)}
                className="w-full sm:w-auto col-span-2 sm:col-auto bg-background border border-border text-foreground text-xs font-medium px-3 py-2.5 rounded-lg focus:outline-none focus:border-primary transition-colors"
              >
                <option value="all">All Classes / Grades</option>
                {uniqueClasses.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            )}

            <span className="col-span-2 sm:ml-auto text-xs text-muted-foreground font-medium text-right sm:text-left">
              {activeTab === 'leads' ? filteredLeads.length : activeTab === 'signed' ? filteredSigs.length : leads.filter(l => !!(l.response_data as Record<string, unknown>)?.portal_created_at).length} shown
            </span>
          </div>
        </div>

        {/* Bulk action bar */}
        {canManage && activeTab === 'leads' && selected.size > 0 && (
          <div className="sticky bottom-3 z-20 sm:static flex flex-col sm:flex-row sm:items-center gap-3 px-3 sm:px-4 py-3 bg-card/95 backdrop-blur border border-border rounded-xl shadow-lg sm:shadow-none">
            <span className="text-xs font-semibold text-foreground">{selected.size} selected</span>
            <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-stretch sm:items-center gap-2 sm:ml-auto">
              <select
                value={bulkStatus}
                onChange={e => setBulkStatus(e.target.value as FormLead['status'])}
                className="col-span-2 sm:col-auto bg-background border border-border text-foreground text-xs font-medium px-2.5 py-2 rounded-lg focus:outline-none focus:border-primary"
              >
                <option value="new">Mark as New</option>
                <option value="contacted">Mark as Contacted</option>
                <option value="enrolled">Mark as Enrolled</option>
                <option value="lost">Mark as Lost</option>
              </select>
              <button
                onClick={applyBulkStatus}
                disabled={bulkUpdating}
                className={btnPrimary}
              >
                {bulkUpdating ? 'Updating…' : 'Update status'}
              </button>
              <button
                onClick={bulkCreatePortals}
                disabled={bulkPortalLoading}
                className={btnSecondary}
                title="Create portal accounts for selected leads without sending logins"
              >
                {bulkPortalLoading ? 'Creating…' : 'Create portals'}
              </button>
              <button
                onClick={bulkSendLogins}
                disabled={bulkSendingLogins}
                className={btnSecondary}
                title="Send or resend login credentials to selected leads"
              >
                {bulkSendingLogins ? 'Sending…' : 'Send logins'}
              </button>
              <button
                onClick={() => setWaBlastOpen(true)}
                className={btnSecondary}
                title="Send WhatsApp to selected leads"
              >
                WhatsApp
              </button>
              <button
                onClick={() => setSelected(new Set())}
                className={`${btnQuietMuted} col-span-2 sm:col-auto`}
              >
                Clear
              </button>
            </div>
          </div>
        )}

        {/* Loading */}
        {loading && (
          <div className="flex justify-center py-20">
            <div className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin" />
          </div>
        )}

        {/* ── Public leads table ──────────────────────────────────────────── */}
        {!loading && activeTab === 'leads' && (
          <div className="bg-card border border-border rounded-xl overflow-hidden">
            {filteredLeads.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-16 gap-2">
                <UserGroupIcon className="w-10 h-10 text-muted-foreground/30" />
                <p className="text-muted-foreground text-sm font-medium">No registrations match your filters</p>
                {(search || statusFilter !== 'all' || progFilter !== 'all' || workflowFilter !== 'all' || schoolFilter !== 'all' || classFilter !== 'all') && (
                  <button
                    onClick={() => { setSearch(''); setStatusFilter('all'); setProgFilter('all'); setWorkflowFilter('all'); setSchoolFilter('all'); setClassFilter('all'); }}
                    className="text-xs text-primary hover:underline mt-1"
                  >
                    Clear filters
                  </button>
                )}
              </div>
            ) : (
              <>
                {/* One scannable card workflow across phone, tablet and desktop. */}
                <div className="grid gap-3 p-3 md:grid-cols-2 xl:grid-cols-3">
                  {filteredLeads.map((lead, i) => {
                    const rd = lead.response_data as Record<string, string>;
                    const status = lead.status ?? 'new';
                    const cfg = STATUS_CFG[status];
                    const isPending = lead.match_status === 'pending_review';
                    const isApproved = lead.match_status === 'approved';
                    const { label: scoreLabel, tone: scoreTone } = leadScore(lead);
                    const workflow = getLeadWorkflowState(lead);
                    const prog =
                      rd.program_category === 'young_innovators'
                        ? 'Young Innovators'
                        : rd.program_category === 'teen_developers'
                          ? 'Teen Developers'
                          : rd.program_category || null;

                    return (
                      <article
                        key={lead.id}
                        className={`rounded-xl border border-border bg-background p-3.5 space-y-3 shadow-sm transition-colors ${isPending ? 'border-amber-500/30 bg-amber-500/5' : ''} ${selected.has(lead.id) ? 'border-primary/40 bg-primary/5' : ''}`}
                      >
                        {canManage && <div className="flex items-center justify-between gap-2">
                          <span className={`inline-flex rounded-full border px-2.5 py-1 text-[10px] font-semibold ${workflow.tone}`}>
                            {workflow.label}
                          </span>
                          <span className="text-[10px] text-muted-foreground">Next step</span>
                        </div>}
                        <div className="flex items-start gap-3">
                          {canManage && <input
                            type="checkbox"
                            checked={selected.has(lead.id)}
                            onChange={() => toggleSelect(lead.id)}
                            className="mt-1.5 h-4 w-4 rounded accent-primary cursor-pointer shrink-0"
                            aria-label={`Select ${rd.parent_name || 'lead'}`}
                          />}
                          <div className="min-w-0 flex-1 space-y-2">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="text-[10px] font-mono text-muted-foreground tabular-nums">
                                  #{i + 1} · {fmtDate(lead.submitted_at)} {fmtTime(lead.submitted_at)}
                                </p>
                                <p className="text-sm font-semibold text-foreground leading-snug mt-0.5">
                                  {rd.parent_name || '—'}
                                </p>
                              </div>
                              {!canManage ? <span className={`shrink-0 rounded-md border px-2 py-1.5 text-[11px] font-medium ${cfg.cls}`}>{cfg.label}</span> : <select
                                value={status}
                                disabled={updatingId === lead.id}
                                onChange={e => updateStatus(lead.id, e.target.value as FormLead['status'])}
                                className={`text-[11px] font-medium px-2 py-1.5 rounded-md border cursor-pointer disabled:opacity-50 outline-none shrink-0 min-h-[36px] ${cfg.cls}`}
                                style={{ background: 'transparent' }}
                              >
                                {Object.entries(STATUS_CFG).map(([val, c]) => (
                                  <option key={val} value={val} className="bg-card text-foreground">{c.label}</option>
                                ))}
                              </select>}
                            </div>

                            <div className="rounded-lg bg-muted/40 px-3 py-2 space-y-1">
                              <div className="flex items-center justify-between gap-2">
                                <p className="text-sm font-medium text-foreground">{rd.child_name || '—'}</p>
                                {Array.isArray((lead.response_data as Record<string, unknown>)?.children)
                                  && ((lead.response_data as Record<string, unknown>).children as unknown[]).length > 1 && (
                                  <span className="inline-flex shrink-0 items-center rounded-full border border-violet-500/30 bg-violet-500/10 px-2 py-0.5 text-[10px] font-semibold text-violet-700 dark:text-violet-300">
                                    {((lead.response_data as Record<string, unknown>).children as unknown[]).length} siblings
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] text-muted-foreground">
                                {[
                                  rd.child_age ? `Age ${rd.child_age}` : null,
                                  rd.child_class,
                                  lead.child_current_school || rd.child_current_school,
                                ].filter(Boolean).join(' · ') || '—'}
                              </p>
                              {Array.isArray((lead.response_data as Record<string, unknown>)?.children)
                                && ((lead.response_data as Record<string, unknown>).children as Array<{ name?: string; age?: string; class?: string }>)
                                  .slice(1)
                                  .filter(sib => sib?.name?.trim())
                                  .map((sib, sibIdx) => (
                                    <p key={sibIdx} className="text-[11px] font-medium text-foreground/90 pt-0.5 border-t border-border/50">
                                      + {sib.name}{sib.age ? ` · Age ${sib.age}` : ''}{sib.class ? ` · ${sib.class}` : ''}
                                    </p>
                                  ))}
                              {(prog || scoreLabel) && (
                                <p className={`text-[11px] font-medium ${scoreTone}`}>
                                  {[prog, scoreLabel].filter(Boolean).join(' · ')}
                                </p>
                              )}
                            </div>

                            <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                              {(lead.email || rd.parent_email) && (
                                <a href={`mailto:${lead.email ?? rd.parent_email}`} className="font-mono break-all hover:text-foreground">
                                  {lead.email ?? rd.parent_email}
                                </a>
                              )}
                              {rd.parent_whatsapp && (
                                <a
                                  href={`https://wa.me/${rd.parent_whatsapp.replace(/\D/g, '')}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="hover:text-foreground"
                                >
                                  {rd.parent_whatsapp}
                                </a>
                              )}
                            </div>
                          </div>
                        </div>

                        {!canManage ? null : isPending && lead.match_candidate ? (
                          <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 space-y-2">
                            <div>
                              <p className={metaLabel}>Possible match</p>
                              <p className="text-xs font-medium text-foreground mt-0.5">
                                {lead.match_candidate.full_name}
                              </p>
                              <p className="text-[11px] text-muted-foreground">
                                {[lead.match_candidate.section_class, lead.match_confidence ? `${lead.match_confidence} confidence` : null]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </p>
                            </div>
                            <div className="flex gap-2">
                              <button
                                disabled={reviewingId === lead.id}
                                onClick={() => reviewLead(lead.id, 'approve')}
                                className={`${btnQuiet} min-h-[36px]`}
                              >
                                {reviewingId === lead.id ? '…' : 'Confirm'}
                              </button>
                              <button
                                disabled={reviewingId === lead.id}
                                onClick={() => reviewLead(lead.id, 'reject')}
                                className={`${btnQuietMuted} min-h-[36px]`}
                              >
                                Dismiss
                              </button>
                            </div>
                          </div>
                        ) : isApproved ? (
                          <p className={metaOk}>Match approved</p>
                        ) : null}

                        {canManage && <details className="group rounded-lg border border-border bg-background">
                          <summary className="cursor-pointer list-none px-3 py-2.5 text-xs font-medium text-foreground flex items-center justify-between gap-2 [&::-webkit-details-marker]:hidden">
                            <span>Actions &amp; portal</span>
                            <span className="text-muted-foreground group-open:rotate-180 transition-transform">▾</span>
                          </summary>
                          <div className="px-3 pb-3 border-t border-border pt-3">
                            <p className="mb-3 text-xs text-muted-foreground">{workflow.description}</p>
                            {renderLeadActions(lead)}
                          </div>
                        </details>}
                      </article>
                    );
                  })}
                </div>

                {/* Legacy datasheet is retained as a non-rendered print-safe fallback while cards are the canonical workspace. */}
                <div className="hidden" aria-hidden="true">
                <table className="w-full min-w-[1100px] border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-border bg-muted/50">
                      <th className="px-3 py-2.5 w-10 sticky left-0 z-20 bg-muted/95 backdrop-blur">
                        <input
                          type="checkbox"
                          checked={selected.size > 0 && selected.size === filteredLeads.length}
                          ref={el => { if (el) el.indeterminate = selected.size > 0 && selected.size < filteredLeads.length; }}
                          onChange={toggleSelectAll}
                          className="rounded accent-primary cursor-pointer"
                        />
                      </th>
                      <th className="text-left text-[10px] font-medium text-muted-foreground uppercase tracking-wider px-3 py-2.5 w-10">#</th>
                      <th className="text-left text-[10px] font-medium text-muted-foreground uppercase tracking-wider px-3 py-2.5 whitespace-nowrap">Date</th>
                      <th className="text-left text-[10px] font-medium text-muted-foreground uppercase tracking-wider px-3 py-2.5 sticky left-10 z-20 bg-muted/95 backdrop-blur min-w-[160px]">Parent</th>
                      <th className="text-left text-[10px] font-medium text-muted-foreground uppercase tracking-wider px-3 py-2.5">Child</th>
                      <th className="text-left text-[10px] font-medium text-muted-foreground uppercase tracking-wider px-3 py-2.5">School</th>
                      <th className="text-left text-[10px] font-medium text-muted-foreground uppercase tracking-wider px-3 py-2.5">Programme</th>
                      <th className="text-left text-[10px] font-medium text-muted-foreground uppercase tracking-wider px-3 py-2.5">Score</th>
                      {form?.form_type === 'assessment' && (
                        <>
                          <th className="text-left text-[10px] font-medium text-muted-foreground uppercase tracking-wider px-3 py-2.5">Prior Coding</th>
                          <th className="text-left text-[10px] font-medium text-muted-foreground uppercase tracking-wider px-3 py-2.5">Goal</th>
                          <th className="text-left text-[10px] font-medium text-muted-foreground uppercase tracking-wider px-3 py-2.5">Schedule</th>
                        </>
                      )}
                      <th className="text-left text-[10px] font-medium text-muted-foreground uppercase tracking-wider px-3 py-2.5">Match</th>
                      <th className="text-left text-[10px] font-medium text-muted-foreground uppercase tracking-wider px-3 py-2.5">Status</th>
                      <th className="text-left text-[10px] font-medium text-muted-foreground uppercase tracking-wider px-3 py-2.5">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredLeads.map((lead, i) => {
                      const rd  = lead.response_data as Record<string, string>;
                      const waNum = rd.parent_whatsapp?.replace(/\D/g, '');
                      const status = lead.status ?? 'new';
                      const cfg    = STATUS_CFG[status];

                      const isPending  = lead.match_status === 'pending_review';
                      const isApproved = lead.match_status === 'approved';
                      const rowBg = selected.has(lead.id)
                        ? 'bg-primary/5'
                        : isPending
                          ? 'bg-amber-500/5'
                          : i % 2 === 0
                            ? 'bg-card'
                            : 'bg-muted/20';
                      const stickyBg = selected.has(lead.id)
                        ? 'bg-primary/5'
                        : isPending
                          ? 'bg-amber-50 dark:bg-amber-950/40'
                          : i % 2 === 0
                            ? 'bg-card'
                            : 'bg-muted/30';

                      return (
                        <tr key={lead.id} className={`border-b border-border/60 transition-colors hover:bg-muted/30 ${rowBg}`}>
                          <td className={`px-3 py-2.5 sticky left-0 z-10 ${stickyBg}`}>
                            <input
                              type="checkbox"
                              checked={selected.has(lead.id)}
                              onChange={() => toggleSelect(lead.id)}
                              className="rounded accent-primary cursor-pointer"
                            />
                          </td>
                          <td className="px-3 py-2.5 text-[11px] font-mono text-muted-foreground tabular-nums">{i + 1}</td>

                          <td className="px-3 py-2.5 whitespace-nowrap">
                            <p className="text-[11px] font-medium text-foreground tabular-nums">{fmtDate(lead.submitted_at)}</p>
                            <p className="text-[10px] text-muted-foreground tabular-nums">{fmtTime(lead.submitted_at)}</p>
                          </td>

                          <td className={`px-3 py-2.5 min-w-[160px] sticky left-10 z-10 ${stickyBg}`}>
                            <p className="text-sm font-semibold text-foreground">{rd.parent_name || '—'}</p>
                            {(lead.email || rd.parent_email) && (
                              <a href={`mailto:${lead.email ?? rd.parent_email}`} className="text-[10px] font-mono text-muted-foreground hover:text-primary transition-colors block truncate max-w-[200px]">
                                {lead.email ?? rd.parent_email}
                              </a>
                            )}
                            {rd.parent_whatsapp && (
                              <a href={`https://wa.me/${waNum}`} target="_blank" rel="noopener noreferrer"
                                className="text-[11px] text-muted-foreground hover:text-foreground transition-colors">
                                {rd.parent_whatsapp}
                              </a>
                            )}
                          </td>

                          <td className="px-3 py-2.5 min-w-[130px]">
                            <p className="text-sm font-medium text-foreground">{rd.child_name || '—'}</p>
                            <p className="text-[11px] text-muted-foreground">
                              {[
                                rd.child_gender === 'male' ? 'Male' : rd.child_gender === 'female' ? 'Female' : null,
                                rd.child_age ? `Age ${rd.child_age}` : null,
                                rd.child_class,
                              ].filter(Boolean).join(' · ') || '—'}
                            </p>
                          </td>

                          <td className="px-3 py-2.5">
                            <p className="text-xs text-muted-foreground max-w-[140px]">
                              {lead.child_current_school || rd.child_current_school || '—'}
                            </p>
                          </td>

                          <td className="px-3 py-2.5">
                            {rd.program_category ? (
                              <p className="text-xs font-medium text-foreground">
                                {rd.program_category === 'young_innovators' ? 'Young Innovators' : rd.program_category === 'teen_developers' ? 'Teen Developers' : progLabel(rd.program_category)}
                              </p>
                            ) : (
                              <span className="text-xs text-muted-foreground">—</span>
                            )}
                          </td>

                          <td className="px-3 py-2.5">
                            {(() => {
                              const { label, tone } = leadScore(lead);
                              const ageHint = suggestProg(rd.child_age);
                              const programMismatch = ageHint && rd.program_category &&
                                ((ageHint === 'Young Innovators' && rd.program_category !== 'young_innovators') ||
                                 (ageHint === 'Teen Developers' && rd.program_category !== 'teen_developers'));
                              return (
                                <div className="space-y-0.5">
                                  <p className={`text-xs font-medium ${tone}`}>{label}</p>
                                  {programMismatch && (
                                    <p className="text-[11px] text-amber-700 dark:text-amber-400" title={`Age ${rd.child_age} suggests ${ageHint}`}>
                                      Check programme
                                    </p>
                                  )}
                                </div>
                              );
                            })()}
                          </td>

                          {form?.form_type === 'assessment' && (
                            <>
                              <td className="px-3 py-2.5">
                                <p className="text-xs text-muted-foreground">
                                  {(rd as any).prior_coding === 'yes'
                                    ? `Yes${(rd as any).prior_platform ? `: ${(rd as any).prior_platform}` : ''}`
                                    : (rd as any).prior_coding === 'no' ? 'No' : '—'}
                                </p>
                              </td>
                              <td className="px-3 py-2.5">
                                <p className="text-xs text-muted-foreground max-w-[120px]">{(rd as any).learning_goal || '—'}</p>
                              </td>
                              <td className="px-3 py-2.5">
                                <p className="text-xs text-muted-foreground">{(rd as any).preferred_schedule || '—'}</p>
                              </td>
                            </>
                          )}

                          <td className="px-3 py-2.5 min-w-[150px]">
                            {isPending && lead.match_candidate ? (
                              <div className="space-y-2">
                                <div>
                                  <p className={metaLabel}>Possible match</p>
                                  <p className="text-xs font-medium text-foreground leading-snug mt-0.5">
                                    {lead.match_candidate.full_name}
                                  </p>
                                  <p className="text-[11px] text-muted-foreground">
                                    {[lead.match_candidate.section_class, lead.match_confidence ? `${lead.match_confidence} confidence` : null]
                                      .filter(Boolean)
                                      .join(' · ')}
                                  </p>
                                </div>
                                {canManage && <div className="flex gap-1.5">
                                  <button
                                    disabled={reviewingId === lead.id}
                                    onClick={() => reviewLead(lead.id, 'approve')}
                                    className={btnQuiet}
                                    title={`Confirm match with ${lead.match_candidate.full_name}`}
                                  >
                                    {reviewingId === lead.id ? '…' : 'Confirm'}
                                  </button>
                                  <button
                                    disabled={reviewingId === lead.id}
                                    onClick={() => reviewLead(lead.id, 'reject')}
                                    className={btnQuietMuted}
                                  >
                                    Dismiss
                                  </button>
                                </div>}
                              </div>
                            ) : isApproved ? (
                              <div>
                                <p className={metaLabel}>Match</p>
                                <p className={`${metaOk} mt-0.5`}>Approved</p>
                              </div>
                            ) : lead.contact_id ? (
                              <div>
                                <p className={metaLabel}>CRM</p>
                                <p className="text-xs text-foreground mt-0.5">Contact saved</p>
                              </div>
                            ) : (
                              <span className="text-xs text-muted-foreground">—</span>
                            )}
                          </td>

                          <td className="px-3 py-2.5">
                            {!canManage ? <span className={`rounded-md border px-2.5 py-1.5 text-xs font-medium ${cfg.cls}`}>{cfg.label}</span> : <select
                              value={status}
                              disabled={updatingId === lead.id}
                              onChange={e => updateStatus(lead.id, e.target.value as FormLead['status'])}
                              className={`text-xs font-medium px-2.5 py-1.5 rounded-md border cursor-pointer disabled:opacity-50 outline-none ${cfg.cls}`}
                              style={{ background: 'transparent' }}
                            >
                              {Object.entries(STATUS_CFG).map(([val, c]) => (
                                <option key={val} value={val} className="bg-card text-foreground">{c.label}</option>
                              ))}
                            </select>}
                          </td>

                          <td className="px-3 py-2.5 min-w-[220px]">
                            {renderLeadActions(lead)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                </div>
              </>
            )}
          </div>
        )}

        {/* ── Portal Log tab ──────────────────────────────────────────────── */}
        {!loading && activeTab === 'portal-log' && (() => {
          const logLeads = leads
            .filter(l => !!(l.response_data as Record<string, unknown>)?.portal_created_at)
            .sort((a, b) => {
              const ta = (a.response_data as Record<string, unknown>).portal_created_at as string;
              const tb = (b.response_data as Record<string, unknown>).portal_created_at as string;
              return tb.localeCompare(ta);
            });
          return (
            <div className="bg-card border border-border rounded-xl overflow-hidden">
              <div className="px-4 sm:px-5 py-3 border-b border-border bg-muted/30">
                <p className="text-sm font-semibold text-foreground">{logLeads.length} parent portal account{logLeads.length !== 1 ? 's' : ''} created</p>
                <p className="text-[11px] text-muted-foreground mt-0.5">Credentials sent by email and WhatsApp</p>
              </div>

              {logLeads.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-16 gap-3 px-4">
                  <p className="text-muted-foreground text-sm font-medium">No portal accounts have been created yet</p>
                  <p className="text-[11px] text-muted-foreground text-center max-w-xs leading-relaxed">
                    Select leads and use <strong>Create portals</strong> in the bulk bar, or <strong>Create parent + student</strong> on an individual lead.
                  </p>
                </div>
              ) : (
                <>
                  {/* Mobile */}
                  <div className="md:hidden divide-y divide-border">
                    {logLeads.map((lead, i) => {
                      const rd = lead.response_data as Record<string, unknown>;
                      const createdAt  = rd.portal_created_at as string;
                      const channels   = Array.isArray(rd.portal_credentials_sent) ? rd.portal_credentials_sent as string[] : [];
                      const createdBy  = rd.portal_created_by as string ?? 'Staff';
                      const parentName = (rd.parent_name as string) || 'Parent/Guardian';
                      const email      = lead.email ?? (rd.parent_email as string) ?? '';
                      const childrenArr = Array.isArray(rd.children) ? (rd.children as Array<Record<string, string>>) : null;
                      const childDisplay = childrenArr
                        ? childrenArr.map(c => c.name).filter(Boolean).join(', ')
                        : (rd.child_name as string) || '—';
                      const status = lead.status ?? 'new';
                      const cfg = STATUS_CFG[status];
                      return (
                        <article key={lead.id} className="p-3.5 space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-[10px] font-mono text-muted-foreground tabular-nums">
                                #{i + 1} · {fmtDate(createdAt)} {fmtTime(createdAt)}
                              </p>
                              <p className="text-sm font-semibold text-foreground mt-0.5">{parentName}</p>
                              {email && <p className="text-[11px] font-mono text-muted-foreground break-all">{email}</p>}
                            </div>
                            <span className={`text-[11px] font-medium px-2 py-1 rounded-md border shrink-0 ${cfg.cls}`}>{cfg.label}</span>
                          </div>
                          <p className="text-xs text-foreground">{childDisplay}</p>
                          <p className="text-[11px] text-muted-foreground">
                            {[
                              channels.length ? channels.map(ch => ch === 'email' ? 'Email' : 'WhatsApp').join(' · ') : 'No credentials recorded',
                              `by ${createdBy}`,
                            ].join(' · ')}
                          </p>
                        </article>
                      );
                    })}
                  </div>

                  {/* Desktop */}
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-border bg-muted/40">
                          <th className="text-left text-[10px] font-medium text-muted-foreground uppercase tracking-wider px-3 py-2.5 w-8">#</th>
                          <th className="text-left text-[10px] font-medium text-muted-foreground uppercase tracking-wider px-3 py-2.5">Created</th>
                          <th className="text-left text-[10px] font-medium text-muted-foreground uppercase tracking-wider px-3 py-2.5">Parent</th>
                          <th className="text-left text-[10px] font-medium text-muted-foreground uppercase tracking-wider px-3 py-2.5">Child(ren)</th>
                          <th className="text-left text-[10px] font-medium text-muted-foreground uppercase tracking-wider px-3 py-2.5">Credentials</th>
                          <th className="text-left text-[10px] font-medium text-muted-foreground uppercase tracking-wider px-3 py-2.5">Created By</th>
                          <th className="text-left text-[10px] font-medium text-muted-foreground uppercase tracking-wider px-3 py-2.5">Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {logLeads.map((lead, i) => {
                          const rd = lead.response_data as Record<string, unknown>;
                          const createdAt  = rd.portal_created_at as string;
                          const channels   = Array.isArray(rd.portal_credentials_sent) ? rd.portal_credentials_sent as string[] : [];
                          const createdBy  = rd.portal_created_by as string ?? 'Staff';
                          const parentName = (rd.parent_name as string) || 'Parent/Guardian';
                          const email      = lead.email ?? (rd.parent_email as string) ?? '';
                          const childrenArr = Array.isArray(rd.children) ? (rd.children as Array<Record<string, string>>) : null;
                          const childDisplay = childrenArr
                            ? childrenArr.map(c => c.name).filter(Boolean).join(', ')
                            : (rd.child_name as string) || '—';
                          const status = lead.status ?? 'new';
                          const cfg = STATUS_CFG[status];
                          return (
                            <tr key={lead.id} className={`border-b border-border/60 hover:bg-muted/20 ${i % 2 === 0 ? 'bg-card' : 'bg-muted/15'}`}>
                              <td className="px-3 py-2.5 text-[11px] font-mono text-muted-foreground tabular-nums">{i + 1}</td>
                              <td className="px-3 py-2.5 whitespace-nowrap">
                                <p className="text-[11px] font-medium text-foreground tabular-nums">{fmtDate(createdAt)}</p>
                                <p className="text-[10px] text-muted-foreground tabular-nums">{fmtTime(createdAt)}</p>
                              </td>
                              <td className="px-3 py-2.5 min-w-[180px]">
                                <p className="text-sm font-semibold text-foreground">{parentName}</p>
                                {email && (
                                  <a href={`mailto:${email}`} className="text-[10px] font-mono text-muted-foreground hover:text-primary transition-colors block truncate max-w-[200px]">
                                    {email}
                                  </a>
                                )}
                              </td>
                              <td className="px-3 py-2.5 min-w-[140px]">
                                <p className="text-sm text-foreground">{childDisplay}</p>
                                {childrenArr && childrenArr.length > 1 && (
                                  <p className="text-[10px] text-muted-foreground">{childrenArr.length} children</p>
                                )}
                              </td>
                              <td className="px-3 py-2.5">
                                <div className="flex flex-wrap gap-1">
                                  {channels.length === 0 ? (
                                    <span className="text-[11px] text-muted-foreground">None recorded</span>
                                  ) : (
                                    channels.map(ch => (
                                      <span key={ch} className="text-xs font-medium text-muted-foreground">
                                        {ch === 'email' ? 'Email' : 'WhatsApp'}
                                      </span>
                                    ))
                                  )}
                                </div>
                              </td>
                              <td className="px-3 py-2.5">
                                <p className="text-xs text-muted-foreground">{createdBy}</p>
                              </td>
                              <td className="px-3 py-2.5">
                                <span className={`text-xs font-medium px-2 py-1 rounded-md border ${cfg.cls}`}>{cfg.label}</span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          );
        })()}

        {/* ── Portal signatures table ─────────────────────────────────────── */}
        {!loading && activeTab === 'signed' && (
          <div className="bg-card border border-border rounded-xl overflow-hidden">
            {filteredSigs.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-16 gap-2">
                <CheckCircleIcon className="w-10 h-10 text-muted-foreground/30" />
                <p className="text-muted-foreground text-sm font-medium">No portal signatures yet</p>
              </div>
            ) : (
              <>
                <div className="md:hidden divide-y divide-border">
                  {filteredSigs.map((s, i) => {
                    const rd = (s.response_data ?? {}) as Record<string, string>;
                    return (
                      <article key={s.id} className="p-3.5 space-y-1.5">
                        <p className="text-[10px] font-mono text-muted-foreground tabular-nums">
                          #{i + 1} · {fmtDate(s.signed_at)} {fmtTime(s.signed_at)}
                        </p>
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-sm font-semibold text-foreground">{s.portal_users?.full_name ?? '—'}</p>
                          <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 shrink-0">Signed</span>
                        </div>
                        {s.portal_users?.email && (
                          <a href={`mailto:${s.portal_users.email}`} className="block text-[11px] font-mono text-muted-foreground break-all">
                            {s.portal_users.email}
                          </a>
                        )}
                        <div className="rounded-lg bg-muted/40 px-3 py-2">
                          <p className="text-sm font-medium text-foreground">{rd.child_name || '—'}</p>
                          <p className="text-[11px] text-muted-foreground">
                            {[
                              rd.child_age && `Age ${rd.child_age}`,
                              rd.child_class,
                              rd.program_category === 'young_innovators'
                                ? 'Young Innovators'
                                : rd.program_category === 'teen_developers'
                                  ? 'Teen Developers'
                                  : rd.program_category
                                    ? progLabel(String(rd.program_category))
                                    : null,
                            ].filter(Boolean).join(' · ') || '—'}
                          </p>
                        </div>
                      </article>
                    );
                  })}
                </div>

                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-border bg-muted/40">
                        <th className="text-left text-[10px] font-medium text-muted-foreground uppercase tracking-wider px-3 py-2.5 w-8">#</th>
                        <th className="text-left text-[10px] font-medium text-muted-foreground uppercase tracking-wider px-3 py-2.5">Signed</th>
                        <th className="text-left text-[10px] font-medium text-muted-foreground uppercase tracking-wider px-3 py-2.5">Parent / Guardian</th>
                        <th className="text-left text-[10px] font-medium text-muted-foreground uppercase tracking-wider px-3 py-2.5">Child</th>
                        <th className="text-left text-[10px] font-medium text-muted-foreground uppercase tracking-wider px-3 py-2.5">Programme</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredSigs.map((s, i) => {
                        const rd  = (s.response_data ?? {}) as Record<string, string>;
                        return (
                          <tr key={s.id} className={`border-b border-border/60 hover:bg-muted/20 ${i % 2 === 0 ? 'bg-card' : 'bg-muted/15'}`}>
                            <td className="px-3 py-2.5 text-[11px] font-mono text-muted-foreground tabular-nums">{i + 1}</td>
                            <td className="px-3 py-2.5 whitespace-nowrap">
                              <p className="text-[11px] font-medium text-foreground tabular-nums">{fmtDate(s.signed_at)}</p>
                              <p className="text-[10px] text-muted-foreground tabular-nums">{fmtTime(s.signed_at)}</p>
                            </td>
                            <td className="px-3 py-2.5 min-w-[180px]">
                              <div className="flex items-center gap-2">
                                <p className="text-sm font-semibold text-foreground">{s.portal_users?.full_name ?? '—'}</p>
                                <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">Signed</span>
                              </div>
                              {s.portal_users?.email && (
                                <a href={`mailto:${s.portal_users.email}`} className="text-[10px] font-mono text-muted-foreground hover:text-primary transition-colors">
                                  {s.portal_users.email}
                                </a>
                              )}
                              {s.portal_users?.phone && (
                                <p className="text-[10px] text-muted-foreground">{s.portal_users.phone}</p>
                              )}
                            </td>
                            <td className="px-3 py-2.5 min-w-[140px]">
                              <p className="text-sm font-medium text-foreground">{rd.child_name || '—'}</p>
                              <p className="text-[10px] text-muted-foreground">
                                {[rd.child_age && `Age ${rd.child_age}`, rd.child_class].filter(Boolean).join(' · ') || ''}
                              </p>
                            </td>
                            <td className="px-3 py-2.5">
                              {rd.program_category ? (
                                <span className="text-xs font-medium text-foreground">
                                  {rd.program_category === 'young_innovators' ? 'Young Innovators' : rd.program_category === 'teen_developers' ? 'Teen Developers' : progLabel(String(rd.program_category))}
                                </span>
                              ) : (
                                <span className="text-xs text-muted-foreground">—</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        )}

      </div>

      {/* ── Class picker (before creating portal accounts) ─────────────────── */}
      {classModal && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60 backdrop-blur-sm" onClick={() => !creatingPortalId && setClassModal(null)}>
          <div role="dialog" aria-modal="true" className="bg-card border border-border rounded-t-2xl sm:rounded-2xl w-full max-w-md p-5 sm:p-6 space-y-4 max-h-[92dvh] overflow-y-auto" onClick={e => e.stopPropagation()}>
            <div>
              <h3 className="text-lg font-semibold text-foreground">Create portal accounts</h3>
              <p className="text-xs text-muted-foreground mt-1">
                {classModal.parentExists
                  ? 'Parent already has an account — this will create the student login(s) and assign a class.'
                  : 'This creates a parent login and a student login for each child below.'}
              </p>
            </div>

            {/* What will be created */}
            <div className="space-y-2">
              <div className={`rounded-md border px-3 py-2.5 ${
                creatingPhase === 'parent'
                  ? 'border-primary/40 bg-primary/5'
                  : classModal.parentExists
                    ? 'border-border bg-muted/20 opacity-80'
                    : 'border-border bg-muted/30'
              }`}>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-foreground">1. Parent account</p>
                  {creatingPhase === 'parent' ? (
                    <span className="text-[10px] font-medium text-primary">Creating…</span>
                  ) : classModal.parentExists ? (
                    <span className="text-[10px] font-medium text-emerald-700 dark:text-emerald-400">Already exists</span>
                  ) : (
                    <span className="text-[10px] font-medium text-muted-foreground">Will create</span>
                  )}
                </div>
                <p className="text-sm text-foreground mt-1">{classModal.parentName}</p>
                {classModal.parentEmail && (
                  <p className="text-[11px] font-mono text-muted-foreground break-all mt-0.5">{classModal.parentEmail}</p>
                )}
              </div>

              <div className={`rounded-md border px-3 py-2.5 ${
                creatingPhase === 'students'
                  ? 'border-primary/40 bg-primary/5'
                  : 'border-border bg-muted/30'
              }`}>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-foreground">
                    2. Student account{classModal.childNames.length > 1 ? 's' : ''}
                  </p>
                  {creatingPhase === 'students' ? (
                    <span className="text-[10px] font-medium text-primary">Creating…</span>
                  ) : (
                    <span className="text-[10px] font-medium text-muted-foreground">Will create</span>
                  )}
                </div>
                <ul className="mt-1.5 space-y-1">
                  {classModal.childNames.map((name) => (
                    <li key={name} className="text-sm text-foreground">{name}</li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="border-t border-border/60 pt-3 space-y-3">
              <div>
                <p className="text-xs font-semibold text-foreground">Student class</p>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  Choose an official compatible class, or leave blank to use the form's pathway placement.
                </p>
              </div>

              {classesLoading ? (
                <div className="py-4 text-center text-xs text-muted-foreground">Loading classes…</div>
              ) : schoolClasses.length > 0 ? (
                <div className="space-y-1.5 max-h-40 overflow-y-auto">
                  <p className={metaLabel}>Existing classes</p>
                  {schoolClasses.map(c => (
                    <button
                      key={c.id}
                      type="button"
                      disabled={!!creatingPortalId}
                      onClick={() => setClassChoice(c.id)}
                      className={`w-full text-left px-3 py-2 rounded-md text-sm border transition-colors disabled:opacity-50 ${classChoice === c.id ? 'bg-primary/15 border-primary/40 text-foreground' : 'bg-muted/40 border-border text-muted-foreground hover:text-foreground'}`}
                    >
                      {c.name}
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">No compatible class is available yet. The official pathway will resolve placement automatically.</p>
              )}

            </div>

            {creatingPortalId && (
              <div className="flex items-center gap-2 rounded-md border border-border bg-muted/40 px-3 py-2.5">
                <div className="w-4 h-4 border-2 border-primary border-t-transparent rounded-full animate-spin shrink-0" />
                <p className="text-xs text-foreground">
                  {creatingPhase === 'students'
                    ? `Creating student account${classModal.childNames.length > 1 ? 's' : ''}…`
                    : 'Creating parent account…'}
                </p>
              </div>
            )}

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setClassModal(null)}
                disabled={!!creatingPortalId}
                className={`${btnSecondary} flex-1`}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const m = classModal;
                  if (!m) return;
                  const existing = schoolClasses.find(c => c.id === classChoice);
                  createPortalAccount(m.leadId, m.parentName, existing ? { classId: existing.id } : undefined);
                }}
                disabled={!!creatingPortalId}
                className={`${btnPrimary} flex-[2]`}
              >
                {creatingPortalId
                  ? (creatingPhase === 'students' ? 'Creating student…' : 'Creating parent…')
                  : classModal.parentExists
                    ? 'Create student account'
                    : 'Create parent + student'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Roster sibling review ─────────────────────────────────────────── */}
      {siblingReview && (
        <div className="mobile-native-dialog fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-4">
          <div role="dialog" aria-modal="true" className="w-full max-w-lg rounded-2xl border border-white/10 bg-[#12121e] p-6 shadow-2xl">
            <h3 className="text-base font-semibold text-foreground">Possible siblings on this roster</h3>
            <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">
              These students are at the same school and their name matches{' '}
              <span className="text-muted-foreground">{siblingReview.parentName}</span>. They were{' '}
              <span className="text-amber-600 dark:text-amber-400">not</span> linked automatically — a shared surname is
              not proof of a family. Link only the children you can confirm.
            </p>

            {siblingReview.linked.length > 0 && (
              <p className="mt-3 rounded-xl border border-emerald-500/20 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
                Already linked automatically (their record names this parent):{' '}
                {siblingReview.linked.join(', ')}
              </p>
            )}

            <ul className="mt-4 space-y-2">
              {siblingReview.candidates.map((c) => (
                <li
                  key={c.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/5 px-3 py-2.5"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm text-foreground">{c.name ?? 'Unnamed student'}</span>
                    {c.matchedToken && (
                      <span className="block text-[11px] text-muted-foreground">
                        matched on “{c.matchedToken}” — check this is a family name, not a first name
                      </span>
                    )}
                  </span>
                  <button
                    type="button"
                    disabled={!siblingReview.parentId || linkingSiblingId === c.id}
                    onClick={() => c.id && siblingReview.parentId
                      && linkSiblingToParent(siblingReview.parentId, c.id, c.name ?? 'student')}
                    className="rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-40"
                  >
                    {linkingSiblingId === c.id ? 'Linking…' : 'Link to parent'}
                  </button>
                </li>
              ))}
            </ul>
            {siblingReview.candidates.length === 0 && (
              <p className="mt-4 text-xs text-muted-foreground">Nothing left to review.</p>
            )}

            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setSiblingReview(null)}
                className="rounded-lg border border-white/10 px-4 py-2 text-sm text-muted-foreground hover:bg-white/5"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Credentials modal ─────────────────────────────────────────────── */}
      {credsModal && (() => {
        const loginUrl = typeof window !== 'undefined' ? `${window.location.origin}/login` : 'https://rillcod.com/login';
        const copyText = [
          `Rillcod portal logins for ${credsModal.parentName}`,
          '',
          credsModal.email && credsModal.password
            ? `Parent account\nUsername: ${credsModal.email}\nPassword: ${credsModal.password}`
            : null,
          ...credsModal.students.map((s) =>
            `Student: ${s.name}\nUsername: ${s.email}\nPassword: ${s.password}`,
          ),
          '',
          `Login: ${loginUrl}`,
          'Please change temporary passwords after first login.',
        ].filter(Boolean).join('\n\n');

        const CredRow = ({
          label,
          username,
          password,
        }: { label: string; username: string; password: string }) => (
          <div className="rounded-md border border-border bg-muted/30 p-3 space-y-2.5">
            <p className="text-xs font-semibold text-foreground">{label}</p>
            <div className="space-y-1">
              <p className={metaLabel}>Username</p>
              <div className="flex items-center gap-2 rounded-md border border-border bg-background px-3 py-2.5">
                <span className="flex-1 text-sm sm:text-base font-mono text-foreground break-all select-all">{username}</span>
                <button
                  type="button"
                  onClick={() => navigator.clipboard.writeText(username)}
                  className={btnQuietMuted}
                >
                  Copy
                </button>
              </div>
            </div>
            <div className="space-y-1">
              <p className={metaLabel}>Password</p>
              <div className="flex items-center gap-2 rounded-md border border-amber-500/30 bg-amber-500/5 px-3 py-2.5">
                <span className="flex-1 text-base sm:text-lg font-mono font-semibold text-foreground break-all select-all tracking-wide">{password}</span>
                <button
                  type="button"
                  onClick={() => navigator.clipboard.writeText(password)}
                  className={btnQuietMuted}
                >
                  Copy
                </button>
              </div>
            </div>
          </div>
        );

        return (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60 backdrop-blur-sm">
            <div role="dialog" aria-modal="true" className="bg-card border border-border rounded-t-2xl sm:rounded-2xl shadow-2xl w-full max-w-lg max-h-[92dvh] overflow-y-auto">
              <div className="sticky top-0 z-10 bg-card border-b border-border/50 px-5 pt-5 pb-4">
                <p className="text-sm font-semibold text-foreground">Account credentials</p>
                <p className="text-[11px] text-muted-foreground mt-0.5">For {credsModal.parentName} — copy or share below</p>
                {credsModal.created && (
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {credsModal.created.parent && (
                      <span className="text-[10px] font-medium px-2 py-0.5 rounded-md border border-emerald-500/30 text-emerald-700 dark:text-emerald-400 bg-emerald-500/10">
                        {credsModal.created.mode === 'resent' ? 'Parent password refreshed' : 'Parent created'}
                      </span>
                    )}
                    {!credsModal.created.parent && credsModal.email && credsModal.created.mode !== 'resent' && (
                      <span className="text-[10px] font-medium px-2 py-0.5 rounded-md border border-border text-muted-foreground bg-muted/40">
                        Parent existed
                      </span>
                    )}
                    {credsModal.created.studentNames.map((name) => (
                      <span
                        key={name}
                        className="text-[10px] font-medium px-2 py-0.5 rounded-md border border-emerald-500/30 text-emerald-700 dark:text-emerald-400 bg-emerald-500/10"
                      >
                        {credsModal.created?.mode === 'resent' ? `Student refreshed · ${name}` : `Student created · ${name}`}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="px-5 py-4 space-y-3">
                {credsModal.note && (
                  <p className="text-xs text-muted-foreground leading-relaxed">{credsModal.note}</p>
                )}

                {credsModal.email && credsModal.password && (
                  <CredRow
                    label="Parent account"
                    username={credsModal.email}
                    password={credsModal.password}
                  />
                )}

                {credsModal.email && !credsModal.password && (
                  <div className="rounded-md border border-border bg-muted/30 p-3 space-y-1">
                    <p className="text-xs font-semibold text-foreground">Parent account</p>
                    <p className={metaLabel}>Username</p>
                    <p className="text-sm font-mono text-foreground break-all select-all">{credsModal.email}</p>
                    <p className="text-[11px] text-muted-foreground pt-1">
                      Password not changed. Use <span className="font-medium text-foreground">Send login</span> to generate a fresh one.
                    </p>
                  </div>
                )}

                {credsModal.students.map((student) => (
                  <CredRow
                    key={`${student.email}-${student.name}`}
                    label={`Student account · ${student.name}`}
                    username={student.email}
                    password={student.password}
                  />
                ))}

                {!credsModal.password && credsModal.students.length === 0 && !credsModal.email && (
                  <p className="text-xs text-muted-foreground">No temporary passwords were returned for this action.</p>
                )}

                <div className="rounded-md border border-border px-3 py-2">
                  <p className={metaLabel}>Login page</p>
                  <p className="text-xs font-mono text-foreground break-all mt-0.5">{loginUrl}</p>
                </div>

                <div className="flex flex-col sm:flex-row gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => navigator.clipboard.writeText(copyText)}
                    className={`${btnSecondary} w-full sm:flex-1`}
                  >
                    Copy all
                  </button>
                  <a
                    href={`https://wa.me/?text=${encodeURIComponent(copyText)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`${btnSecondary} w-full sm:flex-1`}
                  >
                    Share via WhatsApp
                  </a>
                </div>
              </div>

              <div className="sticky bottom-[var(--app-bottom-nav-height)] sm:bottom-0 z-10 bg-card border-t border-border/50 px-5 py-4">
                <button
                  onClick={() => setCredsModal(null)}
                  className={`${btnPrimary} w-full`}
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ── Link Child modal (staff) ──────────────────────────────────────── */}
      {linkChildLeadId && (() => {
        const lead      = leads.find(l => l.id === linkChildLeadId);
        const rd        = (lead?.response_data ?? {}) as Record<string, unknown>;
        const childArr  = Array.isArray(rd.children) ? (rd.children as Array<Record<string, string>>) : null;
        const modalChild = childArr?.[linkChildIndex] ?? null;
        const displayName  = modalChild?.name   || (rd.child_name as string)  || '—';
        const displayClass = modalChild?.class  || (rd.child_class as string) || '';
        const isMulti      = (childArr?.length ?? 1) > 1;
        return (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60 backdrop-blur-sm">
            <div role="dialog" aria-modal="true" className="bg-card border border-border rounded-t-2xl sm:rounded-2xl shadow-2xl w-full max-w-md max-h-[92dvh] overflow-y-auto">
              <div className="flex items-center gap-3 px-5 pt-5 pb-4 border-b border-border/50">
                <div>
                  <p className="text-sm font-semibold text-foreground">
                    {isMulti ? `Link child ${linkChildIndex + 1}` : 'Link child'}
                  </p>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    Match a student account for <span className="font-medium text-foreground">{displayName}</span>
                    {displayClass ? ` · ${displayClass}` : ''}
                  </p>
                </div>
                <button onClick={() => setLinkChildLeadId(null)} className="ml-auto text-muted-foreground hover:text-foreground text-sm">Close</button>
              </div>

              <div className="px-5 py-4 space-y-3">
                <input aria-label="Search students in this school"
                  type="search"
                  value={studentSearch}
                  onChange={e => filterStudentOptions(e.target.value)}
                  placeholder="Search students in this school…"
                  className="w-full bg-background border border-border text-foreground text-sm px-3 py-2 rounded-xl focus:outline-none focus:border-primary transition-colors"
                />

                {studentsLoading ? (
                  <div className="flex justify-center py-6">
                    <div className="w-6 h-6 border-4 border-primary border-t-transparent rounded-full animate-spin" />
                  </div>
                ) : studentOptions.length === 0 ? (
                  <div className="text-center py-5 space-y-3">
                    <p className="text-xs text-muted-foreground">
                      {allStudentOptions.length === 0
                        ? `No existing account found for ${displayName}.`
                        : `No student matches “${studentSearch}”.`}
                    </p>
                    <p className="text-[10px] text-muted-foreground/70 leading-relaxed px-2">
                      <strong>{displayName}</strong> doesn’t have a student account yet. This creates a{' '}
                      <strong>student</strong> login only (parent is already linked) and connects them automatically.
                    </p>
                    <button
                      disabled={!!creatingPortalId}
                      onClick={async () => {
                        const theLead = leads.find(l => l.id === linkChildLeadId);
                        const pn = ((theLead?.response_data as Record<string, unknown>)?.parent_name as string) || 'Parent/Guardian';
                        const childIndex = linkChildIndex;
                        setLinkChildLeadId(null);
                        await createPortalAccount(linkChildLeadId, pn, { childIndex });
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-medium rounded-md transition-colors disabled:opacity-50"
                    >
                      {creatingPortalId
                        ? 'Creating student…'
                        : `Create student account · ${displayName.split(' ').slice(0, 2).join(' ')}`}
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {studentOptions.some(student => student.already_linked) && (
                      <p className="text-[11px] leading-relaxed text-amber-800 dark:text-amber-300 bg-amber-500/10 border border-amber-500/20 rounded-md px-3 py-2">
                        Some students are already linked to another parent. Unlink them first, then try again.
                      </p>
                    )}
                    <div className="space-y-1 max-h-60 overflow-y-auto">
                    {studentOptions.slice(0, 30).map(s => (
                      <button
                        key={s.id}
                        disabled={!!linkingStudentId || s.already_linked}
                        onClick={() => linkStudentToParent(linkChildLeadId, s.id)}
                        title={s.already_linked
                          ? `Unlink from ${s.linked_parent || 'the current parent'} before linking here`
                          : `Link ${s.full_name} to this parent`}
                        className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-md text-left transition-colors disabled:opacity-50 disabled:cursor-not-allowed group border ${s.suggested ? 'border-border bg-muted/40 hover:bg-muted/70' : 'border-transparent hover:bg-muted/50'}`}
                      >
                        <div className="flex-1 min-w-0">
                          <p className={`text-sm font-medium truncate ${s.already_linked ? 'text-muted-foreground' : 'text-foreground'}`}>
                            {s.full_name}
                          </p>
                          <p className="text-[11px] text-muted-foreground truncate">
                            {[
                              s.section_class,
                              s.school_name,
                              s.suggested ? 'Suggested match' : null,
                              s.already_linked ? `Linked to ${s.linked_parent || 'another parent'}` : null,
                            ].filter(Boolean).join(' · ') || '—'}
                          </p>
                        </div>
                        <span className={`text-xs font-medium shrink-0 ${s.already_linked ? 'text-muted-foreground' : 'text-primary opacity-0 group-hover:opacity-100 transition-opacity'}`}>
                          {linkingStudentId === s.id ? 'Linking…' : s.already_linked ? 'Unavailable' : 'Link'}
                        </span>
                      </button>
                    ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="px-5 pb-5">
                <button
                  onClick={() => setLinkChildLeadId(null)}
                  className="w-full py-2.5 bg-muted hover:bg-muted/80 text-foreground text-xs font-medium rounded-md transition-colors"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {correcting && <CorrectChild child={correcting} onClose={() => setCorrecting(null)} onSaved={() => { toast.success('Saved.'); void refreshLeadState(correcting.leadId); }} />}

      {/* ── WhatsApp message modal ─────────────────────────────────────────── */}
      {waBlastOpen && (
        <div className="mobile-native-dialog fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div role="dialog" aria-modal="true" className="bg-card border border-border rounded-2xl shadow-2xl w-full max-w-lg">
            <div className="flex items-center gap-3 px-5 pt-5 pb-4 border-b border-border/50">
              <div>
                <p className="text-sm font-semibold text-foreground">WhatsApp message</p>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  Send to {selected.size} selected lead{selected.size === 1 ? '' : 's'}
                </p>
              </div>
              <button onClick={() => setWaBlastOpen(false)} className="ml-auto text-muted-foreground hover:text-foreground text-sm">Close</button>
            </div>
            <div className="px-5 py-4 space-y-3">
              <p className="text-[11px] text-muted-foreground">
                Use <code className="bg-muted px-1 rounded">{'{{name}}'}</code> to personalise with the parent&apos;s name.
              </p>
              <textarea
                value={waMessage}
                onChange={e => setWaMessage(e.target.value)}
                placeholder={`Hi {{name}}, following up about your child's registration at Rillcod Technologies. We would love to confirm their spot. Call ${brandContact.phone} or reply here.`}
                rows={5}
                maxLength={1000}
                className="w-full bg-background border border-border text-foreground text-sm px-3 py-2.5 rounded-md focus:outline-none focus:border-primary resize-none transition-colors"
              />
              <div className="flex justify-between text-[11px] text-muted-foreground">
                <span>{waMessage.length}/1000</span>
                {waResult && <span className="text-emerald-700 dark:text-emerald-400">Sent {waResult.sent}/{waResult.total}</span>}
              </div>
            </div>
            <div className="px-5 pb-5 flex gap-2">
              <button
                onClick={sendBulkWhatsApp}
                disabled={waSending || !waMessage.trim()}
                className={btnPrimary + ' flex-1'}
              >
                {waSending ? 'Sending…' : `Send to ${selected.size}`}
              </button>
              <button onClick={() => setWaBlastOpen(false)} className={btnSecondary}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Hidden QR SVG — XMLSerializer reads it; visibility:hidden keeps it rendered but invisible */}
      {form && (
        <div
          ref={qrSvgWrapperRef}
          style={{ visibility: 'hidden', position: 'absolute', width: 0, height: 0, overflow: 'hidden' }}
          aria-hidden="true"
        >
          <HdQrCode value={consentAccessUrl(appBase, form.access_code)} size={HD_QR_PRINT_LARGE_PX} />
        </div>
      )}
    </div>
  );
}
