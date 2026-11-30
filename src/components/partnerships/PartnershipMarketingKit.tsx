'use client';

import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { brandContact } from '@/config/brand';
import {
  CheckCircleIcon,
  ClipboardIcon,
  DocumentTextIcon,
  PrinterIcon,
  SparklesIcon,
} from '@/lib/icons';

interface PartnershipMarketingKitProps {
  schoolName?: string | null;
  contactPerson?: string | null;
  phone?: string | null;
  studentCount?: number | null;
}

type TemplateKey = 'cold_intro' | 'after_visit' | 'parent_flyer' | 'term_renewal';

function buildWhatsAppUrl(rawPhone: string | null | undefined, message: string): string {
  const digits = String(rawPhone || '').replace(/[^0-9]/g, '');
  const target =
    digits.length >= 10 ? (digits.startsWith('0') ? `234${digits.slice(1)}` : digits) : '';
  const text = encodeURIComponent(message);
  return target ? `https://wa.me/${target}?text=${text}` : `https://wa.me/?text=${text}`;
}

function escapeHtml(text: string): string {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function PartnershipMarketingKit({
  schoolName,
  contactPerson,
  phone,
  studentCount,
}: PartnershipMarketingKitProps) {
  const [template, setTemplate] = useState<TemplateKey>('cold_intro');
  const [calcStudents, setCalcStudents] = useState<string>(String(studentCount && studentCount > 0 ? studentCount : 120));
  const [calcFee, setCalcFee] = useState<string>('15000');
  const [calcSchoolPct, setCalcSchoolPct] = useState<string>('30');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const origin = typeof window !== 'undefined' ? window.location.origin : brandContact.siteUrl;
  const partnershipUrl = `${origin}/partnership`;
  const logoSrc = `${origin}/logo.png`;

  const schoolDisplay = schoolName?.trim() || 'your school';
  const greeting = contactPerson?.trim() ? `Dear ${contactPerson.trim()}` : 'Good day Sir/Ma';

  const calc = useMemo(() => {
    const n = Math.max(0, parseInt(calcStudents, 10) || 0);
    const fee = Math.max(0, parseInt(calcFee, 10) || 0);
    const sPct = Math.min(100, Math.max(0, parseFloat(calcSchoolPct) || 0));
    const rPct = Math.max(0, Math.round((100 - sPct) * 100) / 100);
    const gross = n * fee;
    const schoolShare = Math.round((gross * sPct) / 100);
    const rillcodShare = Math.max(0, gross - schoolShare);
    const annualSchoolShare = schoolShare * 3;
    return { n, fee, sPct, rPct, gross, schoolShare, rillcodShare, annualSchoolShare };
  }, [calcStudents, calcFee, calcSchoolPct]);

  const templates: Record<TemplateKey, { label: string; tag: string; body: string }> = useMemo(
    () => ({
      cold_intro: {
        label: 'School Proprietor Pitch',
        tag: 'First Contact',
        body: `${greeting},\n\nI'm reaching out from *${brandContact.legalName}*. We partner with forward-thinking schools across Nigeria to run a complete *Coding, Robotics & AI STEM Programme* for Basic 1–6, JSS 1–3, and SS 1–3 — with *zero upfront setup cost* to ${schoolDisplay}.\n\n✅ Trained Rillcod STEM instructors & structured curriculum\n✅ Branded student access cards, CBT exams & automated termly report cards\n✅ Flexible revenue-share model (the school keeps ${calc.sPct}% per term)\n\nYou can preview our partnership details or register ${schoolDisplay} in 2 minutes here:\n${partnershipUrl}\n\nMay we schedule a brief 10-minute demo visit this week?\n— ${brandContact.legalName} (${brandContact.phoneShort})`,
      },
      after_visit: {
        label: 'Post-Visit Follow-Up',
        tag: 'Follow-Up',
        body: `${greeting},\n\nThank you for welcoming us to *${schoolDisplay}*! As discussed, here is our quick partnership summary:\n\n• Tracks: Young Innovators (Basic 1–6) & Teen Developers (JSS 1–3, SS 1–3)\n• Estimated Roll: ${calc.n} students @ ₦${calc.fee.toLocaleString('en-NG')}/term\n• Estimated School Share (${calc.sPct}%): ₦${calc.schoolShare.toLocaleString('en-NG')}/term (₦${calc.annualSchoolShare.toLocaleString('en-NG')}/session)\n\nComplete the 2-minute partner form so we can issue your tailored Proposal & MoU:\n${partnershipUrl}\n\nWarm regards,\n${brandContact.legalName}`,
      },
      parent_flyer: {
        label: 'Parent Group Announcement',
        tag: 'For Partner Schools',
        body: `📢 *EXCITING NEWS FOR ${schoolName ? schoolName.toUpperCase() : 'OUR'} PARENTS!*\n\nWe are proud to partner with *Rillcod Technologies* to bring practical *Coding, Robotics, Web Design & AI* to our students this term!\n\n💻 Hands-on weekly sessions (Basic 1–6, JSS 1–3 & SS 1–3)\n📊 Branded Student Portal, CBT Assessments & Termly STEM Report Cards\n🏆 End-of-Term Innovation Showcase & Certificates\n\nFee: ₦${calc.fee.toLocaleString('en-NG')} per term. Kindly register your ward through the school office to secure their seat.\n\nPowered by ${brandContact.legalName} · ${brandContact.web}`,
      },
      term_renewal: {
        label: 'New Term Renewal Nudge',
        tag: 'Retention',
        body: `${greeting},\n\nWe're excited for the new term with *${schoolDisplay}*! Our instructors and updated STEM curriculum (with CBT papers, class-grouped registers & automated report cards) are ready for kickoff.\n\nPlease confirm your preferred start date and class timetable so we can lock in your instructor schedule.\n\nThank you for partnering with ${brandContact.legalName}!`,
      },
    }),
    [greeting, schoolDisplay, schoolName, calc, partnershipUrl],
  );

  const copyText = (key: string, text: string, label: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    toast.success(`${label} copied.`);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const printExecutiveFlyer = () => {
    const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?data=${encodeURIComponent(partnershipUrl)}&size=320x320&ecc=H&margin=4`;
    const html = `<!DOCTYPE html><html><head><meta charset="UTF-8"/>
<title>Rillcod School Partnership Brochure${schoolName ? ` — ${escapeHtml(schoolName)}` : ''}</title>
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:'Segoe UI',Arial,sans-serif;background:#fff;color:#0f172a;padding:14px 18px;font-size:11px;line-height:1.4;-webkit-print-color-adjust:exact;print-color-adjust:exact}
@page{size:A4 portrait;margin:10mm}
@media print{body{padding:0}.keep{break-inside:avoid;page-break-inside:avoid}}
.hero{background:linear-gradient(135deg,#0f172a 0%,#115e59 60%,#0f766e 100%);color:#fff;border-radius:14px;padding:18px 20px;margin-bottom:14px;display:flex;align-items:center;justify-content:space-between;gap:14px}
.brand-row{display:flex;align-items:center;gap:12px}
.logo{width:54px;height:54px;object-fit:contain;background:#fff;border-radius:10px;padding:4px}
.badge{display:inline-block;background:rgba(255,255,255,.16);border:1px solid rgba(255,255,255,.28);padding:3px 9px;border-radius:99px;font-size:8.5px;font-weight:800;text-transform:uppercase;letter-spacing:.7px;margin-bottom:6px}
.hero h1{font-size:20px;font-weight:900;line-height:1.15;letter-spacing:-.3px}
.hero p{font-size:10.5px;opacity:.92;margin-top:5px;max-width:440px}
.grid2{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:12px}
.grid3{display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px;margin-bottom:12px}
.card{border:1px solid #cbd5e1;border-radius:10px;padding:11px 12px;background:#f8fafc}
.card h3{font-size:10.5px;font-weight:900;color:#0f766e;text-transform:uppercase;letter-spacing:.4px;margin-bottom:4px}
.card p,.card li{font-size:10px;color:#334155}
.card ul{padding-left:14px;margin-top:3px}
.card li{margin-bottom:2px}
.section-title{font-size:9.5px;font-weight:900;text-transform:uppercase;letter-spacing:.8px;color:#0f766e;margin:10px 0 6px}
.calc-band{border:2px solid #0f766e;border-radius:12px;overflow:hidden;margin-bottom:12px}
.calc-head{background:#0f766e;color:#fff;padding:7px 12px;font-size:9.5px;font-weight:900;text-transform:uppercase;letter-spacing:.6px}
.calc-grid{display:grid;grid-template-columns:1fr 1fr 1fr;background:#f0fdfa}
.calc-cell{padding:10px 12px;text-align:center;border-right:1px solid #cbd5e1}
.calc-cell:last-child{border-right:none;background:#ccfbf1}
.calc-lbl{font-size:8px;font-weight:800;color:#475569;text-transform:uppercase}
.calc-val{font-size:16px;font-weight:900;color:#0f172a;margin-top:2px}
.cta-box{display:flex;align-items:center;justify-content:space-between;gap:14px;border:1.5px solid #cbd5e1;border-radius:12px;padding:12px 14px;background:#fff}
.qr{width:86px;height:86px;border:1px solid #e2e8f0;border-radius:8px;padding:4px}
.foot{text-align:center;margin-top:10px;font-size:8.5px;color:#64748b}
</style></head><body>
<div class="hero keep">
  <div>
    <div class="brand-row" style="margin-bottom:8px">
      <img src="${logoSrc}" class="logo" onerror="this.style.display='none'" />
      <div>
        <div style="font-size:14px;font-weight:900">${brandContact.legalName}</div>
        <div style="font-size:8.5px;opacity:.85">${brandContact.tagline.replace(/&/g, '&amp;')}</div>
      </div>
    </div>
    <div class="badge">Partner School Programme${schoolName ? ` · Prepared for ${escapeHtml(schoolName)}` : ''}</div>
    <h1>Launch Coding, Robotics &amp; AI in Your School — Zero Setup Cost</h1>
    <p>We provide trained STEM instructors, structured Nigerian-aligned curriculum, student access cards, CBT exams, and automated termly report cards while your school earns a guaranteed revenue share.</p>
  </div>
</div>

<div class="section-title">Structured Learning Pathways (Primary to Senior Secondary)</div>
<div class="grid3 keep">
  <div class="card">
    <h3>Young Innovators</h3>
    <p><strong>Basic 1 – Basic 6</strong></p>
    <ul>
      <li>Visual Coding (Scratch) &amp; Logic</li>
      <li>Interactive Storytelling &amp; Games</li>
      <li>Intro to Robotics &amp; Digital Safety</li>
    </ul>
  </div>
  <div class="card">
    <h3>Teen Developers (JSS)</h3>
    <p><strong>JSS 1 – JSS 3</strong></p>
    <ul>
      <li>HTML, CSS &amp; Web Design</li>
      <li>Python Programming Fundamentals</li>
      <li>Hardware &amp; Problem Solving</li>
    </ul>
  </div>
  <div class="card">
    <h3>Future Engineers (SS)</h3>
    <p><strong>SS 1 – SS 3</strong></p>
    <ul>
      <li>Full-Stack Web &amp; JavaScript</li>
      <li>Applied AI &amp; Data Literacy</li>
      <li>Portfolio Projects &amp; Competitions</li>
    </ul>
  </div>
</div>

<div class="section-title">Why Leading Partner Schools Choose Rillcod</div>
<div class="grid2 keep">
  <div class="card">
    <h3>Complete Academic Delivery</h3>
    <ul>
      <li>Vetted Rillcod instructors on-site or hybrid</li>
      <li>2-page printable CBT &amp; written exam papers</li>
      <li>Automated branded termly STEM report cards</li>
      <li>End-of-term parent demo days &amp; certificates</li>
    </ul>
  </div>
  <div class="card">
    <h3>Zero Admin Burden &amp; Clear Finance</h3>
    <ul>
      <li>Class-grouped payment registers &amp; manual receipts</li>
      <li>Branded Student Access Cards &amp; QR login</li>
      <li>Flexible models: School-Collects or Parent-Direct</li>
      <li>Transparent per-class settlement statements</li>
    </ul>
  </div>
</div>

<div class="calc-band keep">
  <div class="calc-head">Illustrative School Partnership Projection (${calc.n} Students @ ₦${calc.fee.toLocaleString('en-NG')}/Term)</div>
  <div class="calc-grid">
    <div class="calc-cell">
      <div class="calc-lbl">Gross Term Collection</div>
      <div class="calc-val">₦${calc.gross.toLocaleString('en-NG')}</div>
    </div>
    <div class="calc-cell">
      <div class="calc-lbl">School Share (${calc.sPct}% / Term)</div>
      <div class="calc-val" style="color:#0f766e">₦${calc.schoolShare.toLocaleString('en-NG')}</div>
    </div>
    <div class="calc-cell">
      <div class="calc-lbl">Annual School Income (3 Terms)</div>
      <div class="calc-val" style="color:#115e59">₦${calc.annualSchoolShare.toLocaleString('en-NG')}</div>
    </div>
  </div>
</div>

<div class="cta-box keep">
  <div>
    <div style="font-size:11px;font-weight:900;color:#0f766e;text-transform:uppercase;letter-spacing:.4px">Ready to Partner in 4 Simple Steps</div>
    <div style="font-size:10px;color:#334155;margin-top:4px">
      <strong>1.</strong> Scan QR or visit <strong>${escapeHtml(partnershipUrl)}</strong> (2 mins) &nbsp;→&nbsp;
      <strong>2.</strong> Receive tailored Proposal &nbsp;→&nbsp;
      <strong>3.</strong> Digital MoU &nbsp;→&nbsp;
      <strong>4.</strong> Launch in 7 days
    </div>
    <div style="font-size:10px;font-weight:800;color:#0f172a;margin-top:6px">
      📞 ${brandContact.phone} &nbsp;·&nbsp; ✉️ ${brandContact.email} &nbsp;·&nbsp; 🌐 ${brandContact.web}
    </div>
  </div>
  <div style="text-align:center;flex-shrink:0">
    <img src="${qrUrl}" class="qr" alt="Scan to partner" />
    <div style="font-size:7.5px;font-weight:800;color:#475569;margin-top:2px">SCAN TO APPLY</div>
  </div>
</div>

<div class="foot">${brandContact.legalName} · ${brandContact.address}</div>
<script>window.onload = () => { setTimeout(() => window.print(), 450); }</script>
</body></html>`;

    const w = window.open('', '_blank', 'width=920,height=840');
    if (!w) {
      toast.error('Pop-up blocked — allow pop-ups to print the brochure.');
      return;
    }
    w.document.write(html);
    w.document.close();
  };

  const activeTemplate = templates[template];

  return (
    <div className="space-y-5">
      {/* Top Shareable Link + 1-Page Executive Brochure Bar */}
      <div className="rounded-3xl border-2 border-emerald-500/30 bg-gradient-to-br from-emerald-500/[0.08] via-card to-teal-500/[0.05] p-5 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 text-[10px] font-black uppercase tracking-wider">
              <SparklesIcon className="w-3 h-3" />
              Marketing &amp; Teacher Outreach Kit
            </div>
            <h2 className="text-lg font-black text-foreground mt-1.5">
              Pitch &amp; Onboard Partner Schools in Minutes
            </h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Share the live partnership page, calculate school revenue share on the spot, send WhatsApp pitches, or print a 1-page executive flyer.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => copyText('link', partnershipUrl, 'Partnership page link')}
              className="inline-flex min-h-10 items-center gap-1.5 px-3.5 py-2 rounded-xl border border-border bg-card hover:bg-muted text-xs font-black text-foreground"
            >
              {copiedKey === 'link' ? <CheckCircleIcon className="w-4 h-4 text-emerald-600" /> : <ClipboardIcon className="w-4 h-4" />}
              Copy /partnership Link
            </button>
            <button
              type="button"
              onClick={printExecutiveFlyer}
              className="inline-flex min-h-10 items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-black shadow-sm"
            >
              <PrinterIcon className="w-4 h-4" />
              Print 1-Page Flyer PDF
            </button>
          </div>
        </div>

        {/* Live Revenue-Share Quick Estimator */}
        <div className="rounded-2xl border border-border bg-card/90 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] font-black uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
              Instant School Revenue-Share Estimator
            </p>
            <span className="text-[11px] text-muted-foreground">
              Updates the WhatsApp pitch &amp; 1-page brochure automatically
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[10px] font-black uppercase tracking-widest text-muted-foreground mb-1">
                Est. Students
              </label>
              <input
                type="number"
                aria-label="Estimated student count for partnership pitch"
                min={1}
                value={calcStudents}
                onChange={(e) => setCalcStudents(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-border bg-background text-sm font-black text-foreground"
              />
            </div>
            <div>
              <label className="block text-[10px] font-black uppercase tracking-widest text-muted-foreground mb-1">
                Fee / Student (₦)
              </label>
              <input
                type="number"
                aria-label="Termly fee per student for partnership pitch"
                min={0}
                step={500}
                value={calcFee}
                onChange={(e) => setCalcFee(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-border bg-background text-sm font-black text-foreground"
              />
            </div>
            <div>
              <label className="block text-[10px] font-black uppercase tracking-widest text-muted-foreground mb-1">
                School Share (%)
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  aria-label="School revenue share percentage"
                  min={0}
                  max={100}
                  value={calcSchoolPct}
                  onChange={(e) => setCalcSchoolPct(e.target.value)}
                  className="w-20 px-2.5 py-2 rounded-xl border border-border bg-background text-sm font-black text-center text-foreground"
                />
                {['20', '30', '40'].map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setCalcSchoolPct(p)}
                    className={`px-2.5 py-2 rounded-lg text-[10px] font-black border ${
                      calcSchoolPct === p
                        ? 'bg-emerald-700 text-white border-emerald-700'
                        : 'bg-background text-muted-foreground border-border hover:text-foreground'
                    }`}
                  >
                    {p}%
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
            <div className="rounded-xl border border-border bg-muted/30 p-3 text-center">
              <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">Gross / Term</p>
              <p className="text-lg font-black text-foreground tabular-nums">₦{calc.gross.toLocaleString('en-NG')}</p>
            </div>
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-center">
              <p className="text-[10px] font-black uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                School Keeps ({calc.sPct}%)
              </p>
              <p className="text-lg font-black text-emerald-700 dark:text-emerald-300 tabular-nums">
                ₦{calc.schoolShare.toLocaleString('en-NG')}/term
              </p>
              <p className="text-[10px] font-bold text-muted-foreground">
                ₦{calc.annualSchoolShare.toLocaleString('en-NG')} / session
              </p>
            </div>
            <div className="rounded-xl border border-teal-500/30 bg-teal-500/10 p-3 text-center">
              <p className="text-[10px] font-black uppercase tracking-wider text-teal-800 dark:text-teal-300">
                Rillcod Share ({calc.rPct}%)
              </p>
              <p className="text-lg font-black text-teal-800 dark:text-teal-300 tabular-nums">
                ₦{calc.rillcodShare.toLocaleString('en-NG')}/term
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Ready-to-Send WhatsApp Pitch Templates */}
      <div className="rounded-3xl border border-border bg-card p-5 shadow-sm space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <DocumentTextIcon className="w-4 h-4 text-emerald-600" />
            <h3 className="text-sm font-black text-foreground">Ready-to-Send WhatsApp Pitches</h3>
          </div>
          {schoolName && (
            <span className="px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-[10px] font-black">
              Personalised for {schoolName}
            </span>
          )}
        </div>

        <div className="flex flex-wrap gap-1.5">
          {(Object.entries(templates) as Array<[TemplateKey, { label: string; tag: string; body: string }]>).map(
            ([key, t]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTemplate(key)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors ${
                  template === key
                    ? 'bg-emerald-700 text-white border-emerald-700'
                    : 'bg-muted/40 text-foreground border-border hover:bg-muted'
                }`}
              >
                {t.label}
              </button>
            ),
          )}
        </div>

        <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-foreground bg-muted/30 border border-border rounded-2xl p-4">
          {activeTemplate.body}
        </pre>

        <div className="flex flex-wrap items-center gap-2.5">
          <a
            href={buildWhatsAppUrl(phone, activeTemplate.body)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-10 items-center gap-2 px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-black"
          >
            Send via WhatsApp{phone ? ` (${phone})` : ''}
          </a>
          <button
            type="button"
            onClick={() => copyText('tpl', activeTemplate.body, activeTemplate.label)}
            className="inline-flex min-h-10 items-center gap-1.5 px-4 py-2 rounded-xl border border-border bg-card hover:bg-muted text-xs font-bold text-foreground"
          >
            {copiedKey === 'tpl' ? <CheckCircleIcon className="w-4 h-4 text-emerald-600" /> : <ClipboardIcon className="w-4 h-4" />}
            Copy Message
          </button>
        </div>
      </div>
    </div>
  );
}
