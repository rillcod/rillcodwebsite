"use client";

/**
 * The document, full screen, on its own.
 *
 * Viewing used to dump the pages back into the compose form: on a laptop the
 * sheet sat under the offer fields, and on a phone a 45vh toolbar of pitch
 * buttons ate the page. This is one overlay, one document, and a short bar
 * of send / print / download. Pitch copy lives behind “Copy a message”.
 *
 * The templates are print-ready A4 with their own @page rules, so the browser's
 * own print path produces the PDF. Printing the iframe rather than the page
 * means the dashboard's chrome is not in the output.
 *
 * The frame is sandboxed without `allow-scripts`: a stored document is HTML we
 * rendered, but it is also the one string on this page long enough to hide
 * something in. `allow-same-origin` lets the parent reach `contentWindow` to
 * print; `allow-modals` lets the print dialog open at all.
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownTrayIcon,
  ArrowPathIcon,
  ChevronDownIcon,
  EnvelopeIcon,
  LinkIcon,
  PrinterIcon,
  XMarkIcon,
  TrashIcon,
} from "@/lib/icons";
import {
  documentFilename,
  documentPdfBase64,
  downloadDocumentPdf,
} from "@/lib/partnerships/proposal-pdf";
import { brandContact } from "@/config/brand";
import { buildDocumentShareUrl, publicDocumentSharePath } from "@/lib/partnerships/signing";
import { OUTREACH_ANGLES, outreachPlainText } from "@/lib/partnerships/outreach-copy";
import BodyPortal, { useOverlayScrollLock } from "@/components/ui/BodyPortal";
import { measureIssuedDocumentHeight } from "@/lib/partnerships/document-preview-height";
import { PartnershipConfirm } from "./PartnershipConfirm";

/** A4 at 96dpi — the width every page in these templates lays out against. */
const PAGE_W = 794;
/**
 * The most base64 an attachment may carry, in characters.
 *
 * Roughly six megabytes of encoded PDF. Past that the JSON request stops
 * arriving, and the server can only report that it could not read it.
 */
const MAX_ATTACHMENT_CHARS = 6_000_000;

/** Fallback height until the iframe reports how tall the document actually is. */
const FRAME_H = 1500;

function initialPaneW() {
  if (typeof window === "undefined") return PAGE_W;
  return Math.max(280, window.innerWidth - 24);
}

const STATUS_LABEL: Record<string, string> = {
  draft: "Draft — school cannot open this",
  sent: "Sent",
  signed: "Signed",
  declined: "Declined",
  void: "Withdrawn",
};

const BTN =
  "inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3 rounded-xl border border-border bg-muted/40 text-foreground text-xs font-semibold hover:bg-muted transition-colors disabled:opacity-50";

export function IssuedDocumentPreview({
  html,
  reference,
  kind,
  schoolName,
  schoolEmail,
  schoolPhone,
  narrativeSource,
  curriculumEdition,
  loading,
  documentId,
  shareToken,
  accessCode,
  documentStatus,
  canSend,
  onSent,
  onDelete,
  onWithdraw,
  onClose,
}: {
  html: string;
  reference: string;
  kind: "proposal" | "mou";
  schoolName?: string | null;
  schoolEmail?: string | null;
  schoolPhone?: string | null;
  narrativeSource?: "authored" | "ai" | null;
  curriculumEdition?: number | null;
  loading?: boolean;
  /** Set when the preview is showing a stored document that can be emailed. */
  documentId?: string | null;
  /** Secret behind the public link. Absent on a preview, which has no row yet. */
  shareToken?: string | null;
  /** The six digits printed on the document. Absent on a preview, same reason. */
  accessCode?: string | null;
  /** Sent/signed only — drafts are not on the public route. */
  documentStatus?: string | null;
  canSend?: boolean;
  onSent?: () => void | Promise<void>;
  /** Drafts only — a sent copy is the record that it went out. */
  onDelete?: () => void | Promise<void>;
  /** Opened or signed copies — void first, then delete from the list. */
  onWithdraw?: () => void | Promise<void>;
  onClose: () => void;
}) {
  const frameRef = useRef<HTMLIFrameElement>(null);
  /*
    The public link, from the share token and nothing else.

    This was `reference || token`, and a reference is always present — so every
    link this component produced pointed at /p/RC-PROP-2026-00001. That address
    is sequential, printed on the face of the document, and no longer honoured
    by the public route.
  */
  const shareUrl = (t?: string | null) =>
    buildDocumentShareUrl(typeof window === "undefined" ? "" : window.location.origin, t);
  const [saving, setSaving] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [becameSent, setBecameSent] = useState(false);
  const liveStatus = becameSent ? "sent" : documentStatus;
  const publicPath = publicDocumentSharePath(shareToken, liveStatus);
  const stored = Boolean(documentId);
  const title = kind === "mou" ? "Memorandum of Understanding" : "Partnership Proposal";

  const [showEmailField, setShowEmailField] = useState(false);
  const [emailTo, setEmailTo] = useState(schoolEmail || "");
  useEffect(() => {
    setEmailTo(schoolEmail || "");
  }, [schoolEmail, documentId]);
  const [deleting, setDeleting] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  const [ask, setAsk] = useState<"delete" | "withdraw" | null>(null);

  useOverlayScrollLock(true);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function send(to: string) {
    if (!documentId) return;

    setSending(true);
    setError("");
    setNotice("");
    try {
      /*
        The attachment is dropped rather than allowed to sink the send.

        The PDF is rasterised page by page at three times A4, so a ten-page
        proposal encodes to tens of megabytes of base64 — more than a JSON
        request survives. When that happens the document still has to reach
        the school: the route sends it as HTML with the private link, which
        is the whole point of the link.
      */
      let pdf_base64: string | undefined;
      let tooLarge = false;
      let attachmentProblem = "";
      try {
        const doc = frameRef.current?.contentDocument;
        if (doc) {
          const built = await documentPdfBase64(doc);
          if (built.length > MAX_ATTACHMENT_CHARS) tooLarge = true;
          else pdf_base64 = built;
        }
      } catch (e) {
        /*
          A capture that fails must not fail quietly.

          It did, and the document went out as an HTML attachment — which is
          what a school opens, and it does not look like a proposal. The send
          still goes ahead, because the link inside it is what matters most,
          but the reason is carried back to the person who pressed the button.
        */
        pdf_base64 = undefined;
        attachmentProblem = e instanceof Error ? e.message : "the PDF could not be built";
      }

      const res = await fetch("/api/partnerships/documents/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: documentId, to: to.trim() || undefined, pdf_base64 }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Could not send that document.");
      setNotice(
        `Sent to ${json.to} as ${json.format === "pdf" ? "a PDF" : "HTML"} — ${json.attachment}` +
          (tooLarge
            ? ". The PDF was too large to attach, so the document went as HTML with its link."
            : attachmentProblem
              ? `. The PDF could not be built (${attachmentProblem}), so the document went as HTML with its link.`
              : ""),
      );
      setShowEmailField(false);
      setEmailTo("");
      setBecameSent(true);
      await onSent?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not send that document.");
    } finally {
      setSending(false);
    }
  }

  async function deleteStored() {
    if (!onDelete) return;
    setAsk("delete");
  }

  async function withdrawStored() {
    if (!onWithdraw) return;
    setAsk("withdraw");
  }

  async function runAsk() {
    if (ask === "delete") {
      if (!onDelete) return;
      setDeleting(true);
      setError("");
      try {
        await onDelete();
        setAsk(null);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not delete that document.");
        setDeleting(false);
      }
      return;
    }
    if (ask === "withdraw") {
      if (!onWithdraw) return;
      setWithdrawing(true);
      setError("");
      try {
        await onWithdraw();
        setAsk(null);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not withdraw that document.");
        setWithdrawing(false);
      }
    }
  }

  /** Documents issued before the one-page summary existed do not carry it. */
  const hasOnePage = html.includes('class="page page-one"');

  function printOnePage() {
    const win = frameRef.current?.contentWindow;
    const root = frameRef.current?.contentDocument?.documentElement;
    if (!win || !root) return;
    root.classList.add('only-one-page');
    win.addEventListener('afterprint', () => root.classList.remove('only-one-page'), { once: true });
    win.print();
  }

  async function download(onePage = false) {
    const doc = frameRef.current?.contentDocument;
    if (!doc) {
      setError("The preview is still loading.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await downloadDocumentPdf(
        doc,
        documentFilename(kind, onePage ? `${reference}-one-page` : reference),
        onePage ? '.page-one' : undefined,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not build the PDF.");
    } finally {
      setSaving(false);
    }
  }

  /**
   * The document with a base address, so its images can be found.
   *
   * An iframe fed through srcDoc has no URL of its own, so a path like
   * "/images/logo.png" has nothing to resolve against. A single <base> tag
   * makes every relative path resolve against this origin.
   */
  const framedHtml = useMemo(() => {
    if (!html || typeof window === "undefined") return html;
    if (html.includes("<base ")) return html;
    return html.replace(/<head(s[^>]*)?>/i, (m) => `${m}<base href="${window.location.origin}/">`);
  }, [html]);

  const [zoom, setZoom] = useState<"fit" | "75" | "100">("fit");
  const paneRef = useRef<HTMLDivElement>(null);
  const [paneW, setPaneW] = useState(initialPaneW);
  const [docH, setDocH] = useState(FRAME_H);

  /*
    The elements are held in state, not only in refs, because of when they
    arrive.

    This whole overlay renders inside a portal that returns null until its own
    effect has run. So on the render that sets these effects up, neither the pane
    nor the frame is in the document yet: both read null, both give up, and
    nothing ever changes their dependencies to make them try again. The frame
    stayed at its 1500px placeholder for the life of the overlay, which clipped a
    ten-sheet proposal to a sheet and a third — the document opened and would not
    scroll past the first page.

    A callback ref fires when the node actually attaches, so the measurements
    start when there is something to measure.
  */
  const [paneEl, setPaneEl] = useState<HTMLDivElement | null>(null);
  const [frameEl, setFrameEl] = useState<HTMLIFrameElement | null>(null);
  const attachPane = useCallback((node: HTMLDivElement | null) => {
    paneRef.current = node;
    setPaneEl(node);
  }, []);
  const attachFrame = useCallback((node: HTMLIFrameElement | null) => {
    frameRef.current = node;
    setFrameEl(node);
  }, []);

  useLayoutEffect(() => {
    const el = paneEl;
    if (!el) return;
    const measure = () => setPaneW(Math.max(280, el.clientWidth - 24));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [paneEl, loading]);

  useEffect(() => {
    setDocH(FRAME_H);
  }, [framedHtml]);

  useEffect(() => {
    const frame = frameEl;
    if (!frame || !framedHtml || loading) return;

    const updateHeight = () => {
      try {
        const inner = frame.contentDocument || frame.contentWindow?.document;
        if (!inner?.body) return;
        const h = measureIssuedDocumentHeight(inner);
        if (h > 200) {
          setDocH((prev) => (Math.abs(prev - h) > 2 ? h : prev));
        }
      } catch {
        // Sandbox without scripts; same-origin is allowed.
      }
    };

    const onLoad = () => {
      updateHeight();
      const images = frame.contentDocument?.images;
      if (!images) return;
      for (let i = 0; i < images.length; i += 1) {
        images[i].addEventListener("load", updateHeight);
        images[i].addEventListener("error", updateHeight);
      }
    };

    frame.addEventListener("load", onLoad);
    updateHeight();
    const timers = [150, 400, 900, 1800, 3000].map((ms) => window.setTimeout(updateHeight, ms));
    return () => {
      frame.removeEventListener("load", onLoad);
      timers.forEach(window.clearTimeout);
    };
  }, [frameEl, framedHtml, loading]);

  const fitScale = Math.min(1, Math.max(0.25, paneW / PAGE_W));
  const phone = paneW < PAGE_W;
  const scale = phone ? fitScale : zoom === "100" ? 1 : zoom === "75" ? 0.75 : fitScale;
  const sheetH = docH || FRAME_H;

  return (
    <BodyPortal>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="issued-document-title"
        className="fixed inset-0 z-[110] overflow-y-auto overflow-x-hidden overscroll-y-contain bg-background [-webkit-overflow-scrolling:touch]"
      >
        <header className="sticky top-0 z-10 border-b border-border bg-card pt-[max(0.5rem,var(--safe-area-top))]">
          <div className="flex flex-wrap items-center gap-3 px-3 sm:px-4 py-2.5">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-xl border border-border bg-muted/50 text-foreground text-xs font-bold shrink-0"
            >
              <XMarkIcon className="w-4 h-4" />
              Close
            </button>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <h2 id="issued-document-title" className="text-sm font-bold text-foreground truncate">
                  {title}
                </h2>
                <span className="font-mono text-[11px] font-black text-primary">{reference}</span>
                {liveStatus && (
                  <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    {STATUS_LABEL[liveStatus] ?? liveStatus}
                  </span>
                )}
                {!stored && (
                  <span className="text-[10px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                    Not stored yet
                  </span>
                )}
              </div>
              <p className="text-[11px] text-muted-foreground truncate">
                {schoolName ?? "This school"}
                {accessCode ? ` · code ${accessCode}` : ""}
                {narrativeSource === "ai" ? " · AI pitch" : ""}
                {curriculumEdition ? ` · curriculum ${curriculumEdition}` : ""}
              </p>
            </div>

            <div role="group" aria-label="Document zoom" className="flex items-center bg-muted/60 p-0.5 rounded-xl border border-border text-[11px] font-bold text-foreground/80 shrink-0">
              {(["fit", "75", "100"] as const).map((z) => (
                <button
                  key={z}
                  type="button"
                  onClick={() => setZoom(z)}
                  aria-pressed={zoom === z}
                  className={`min-h-11 px-3 rounded-lg transition-all ${
                    zoom === z ? "bg-primary text-primary-foreground shadow-sm" : "hover:text-foreground"
                  }`}
                >
                  {z === "fit" ? "Fit" : `${z}%`}
                </button>
              ))}
            </div>
          </div>

          <div className="hidden sm:flex flex-wrap items-center gap-1.5 px-3 sm:px-4 pb-2.5">
            {canSend && stored && (
              <button
                type="button"
                onClick={() => setShowEmailField((v) => !v)}
                disabled={sending || saving}
                aria-expanded={showEmailField}
                className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold"
              >
                {sending ? (
                  <ArrowPathIcon className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <EnvelopeIcon className="w-3.5 h-3.5" />
                )}
                {sending ? "Sending…" : liveStatus === "sent" ? "Send again" : "Send to the school"}
              </button>
            )}

            <button type="button" onClick={() => void download()} disabled={saving} className={BTN}>
              {saving ? (
                <ArrowPathIcon className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <ArrowDownTrayIcon className="w-3.5 h-3.5" />
              )}
              {saving ? "Building…" : "Download"}
            </button>

            <button
              type="button"
              onClick={() => frameRef.current?.contentWindow?.print()}
              className={BTN}
            >
              <PrinterIcon className="w-3.5 h-3.5" />
              Print
            </button>

            {hasOnePage && (
              <>
                <button type="button" onClick={printOnePage} disabled={loading} className={BTN}>
                  Print one page
                </button>
                <button type="button" onClick={() => void download(true)} disabled={saving} className={BTN}>
                  One-page PDF
                </button>
              </>
            )}

            {publicPath && (
              <>
                <button
                  type="button"
                  onClick={async () => {
                    const url = shareUrl(shareToken);
                    if (!url) return;
                    try {
                      await navigator.clipboard.writeText(url);
                      setNotice("Link copied — paste it to the school.");
                    } catch {
                      setError("Could not copy the link. Please allow clipboard access and try again.");
                    }
                  }}
                  className={BTN}
                >
                  <LinkIcon className="w-3.5 h-3.5" />
                  Copy link
                </button>
                <a href={publicPath} target="_blank" rel="noreferrer" className={BTN}>
                  School’s copy ↗
                </a>
              </>
            )}

            {accessCode && (
              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard.writeText(accessCode).catch(() => null);
                  setNotice(`Access code ${accessCode} copied — they can type it at /p`);
                }}
                className={BTN}
              >
                Copy code
              </button>
            )}

            {onDelete && stored && (
              <button
                type="button"
                onClick={() => void deleteStored()}
                disabled={deleting || sending || saving || withdrawing}
                className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3 rounded-xl border border-destructive/50 text-destructive bg-destructive/5 hover:bg-destructive/15 text-xs font-bold disabled:opacity-50"
              >
                {deleting ? (
                  <ArrowPathIcon className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <TrashIcon className="w-3.5 h-3.5" />
                )}
                {deleting ? (kind === "proposal" ? "Discarding…" : "Deleting…") : kind === "proposal" ? "Discard" : "Delete"}
              </button>
            )}
            {onWithdraw && stored && (
              <button
                type="button"
                onClick={() => void withdrawStored()}
                disabled={withdrawing || sending || saving || deleting}
                className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3 rounded-xl border border-destructive/50 text-destructive bg-destructive/5 hover:bg-destructive/15 text-xs font-bold disabled:opacity-50"
              >
                {withdrawing ? "Withdrawing…" : "Withdraw"}
              </button>
            )}
          </div>

          {publicPath && (
            <details className="group border-t border-border/60 px-3 sm:px-4">
              <summary className="cursor-pointer list-none min-h-11 py-2 flex items-center justify-between gap-2 text-xs font-semibold text-muted-foreground hover:text-foreground">
                <span>Copy a WhatsApp or email message</span>
                <ChevronDownIcon className="w-3.5 h-3.5 shrink-0 transition-transform group-open:rotate-180" />
              </summary>
              <div className="flex flex-wrap items-center gap-1.5 pb-2.5">
                {OUTREACH_ANGLES.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={async () => {
                      const { body } = outreachPlainText(a.id, {
                        schoolName: schoolName || "your school",
                        reference,
                        shareUrl: shareUrl(shareToken),
                      });
                      try {
                        await navigator.clipboard.writeText(body);
                        setNotice(`${a.label} copied — paste it into WhatsApp or an email.`);
                      } catch {
                        setError("Could not copy the message. Please allow clipboard access and try again.");
                      }
                    }}
                    title={a.desc}
                    className={BTN}
                  >
                    {a.icon} {a.label}
                  </button>
                ))}
                <a
                  href={(() => {
                    const digits = String(schoolPhone || "").replace(/[^0-9]/g, "");
                    const target = digits.length >= 10
                      ? (digits.startsWith("0") ? `234${digits.slice(1)}` : digits)
                      : "";
                    const schoolLabel = schoolName || "your school";
                    const msg = kind === "mou"
                      ? [
                          `Hello *${schoolLabel} Leadership*,`,
                          `Your *Memorandum of Understanding (${reference})* with *${brandContact.displayName}* is ready for review and digital sign-off.`,
                          `Once signed, we lock in your preferred weekly timetable slot, and a dedicated facilitator for resumption.`,
                          `*Read & sign securely online:*\n${shareUrl(shareToken)}`,
                          accessCode ? `*Access Code:* ${accessCode}` : null,
                          `Happy to jump on a quick call if you have any questions.\nWarm regards,\n*${brandContact.displayName}*`,
                        ].filter(Boolean).join("\n\n")
                      : [
                          `Hello *${schoolLabel} Leadership*,`,
                          `We have prepared a tailored *Coding & Applied AI Partnership Proposal (${reference})* for *${schoolLabel}*.`,
                          `Our facilitators deliver weekly hands-on coding and AI lessons on your timetable, with a portfolio and a termly report for every learner, and no equipment for your school to buy.`,
                          `*Open your proposal online:*\n${shareUrl(shareToken)}`,
                          accessCode ? `*Access Code:* ${accessCode}` : null,
                          `Would a quick 10-minute call or a free live demo class suit you this week?\nWarm regards,\n*${brandContact.displayName}*`,
                        ].filter(Boolean).join("\n\n");
                    return target
                      ? `https://wa.me/${target}?text=${encodeURIComponent(msg)}`
                      : `https://wa.me/?text=${encodeURIComponent(msg)}`;
                  })()}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-black transition-colors"
                >
                  {schoolPhone ? "Send via WhatsApp" : "Open WhatsApp"}
                </a>
              </div>
            </details>
          )}

          {showEmailField && canSend && stored && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void send(emailTo.trim());
              }}
              className="flex flex-col sm:flex-row gap-2 px-3 sm:px-4 pb-3 border-t border-border/60 pt-2"
            >
              <input
                type="email"
                aria-label="Recipient email address"
                value={emailTo}
                onChange={(e) => setEmailTo(e.target.value)}
                placeholder="Leave blank to use the school's address on file"
                autoComplete="email"
                inputMode="email"
                autoCapitalize="none"
                spellCheck={false}
                className="flex-1 min-w-0 min-h-[44px] px-3 py-2 rounded-xl bg-background border border-border text-base sm:text-sm text-foreground focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
              <div className="flex gap-2">
                <button
                  type="submit"
                  disabled={sending}
                  className="flex-1 sm:flex-none min-h-[44px] px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-black"
                >
                  {sending ? "Sending…" : "Send"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowEmailField(false);
                    setEmailTo("");
                  }}
                  className="min-h-[44px] px-4 py-2 rounded-xl border border-border bg-muted/40 text-foreground text-xs font-bold"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
        </header>

        {error && (
          <p className="px-4 py-2 text-xs text-destructive bg-destructive/10 border-b border-destructive/20 font-medium">
            {error}
          </p>
        )}
        {notice && (
          <p className="px-4 py-2 text-xs text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 border-b border-emerald-500/20 font-medium">
            {notice}
          </p>
        )}
        {loading ? (
          <div className="flex min-h-[50dvh] items-center justify-center bg-slate-100 dark:bg-slate-950">
            <div className="flex flex-col items-center gap-3">
              <ArrowPathIcon className="w-8 h-8 text-primary animate-spin" />
              <p className="text-xs text-muted-foreground font-medium">Rendering document…</p>
            </div>
          </div>
        ) : (
          <div
            ref={attachPane}
            className="overflow-x-auto bg-slate-100 dark:bg-slate-950 p-3 pb-28 md:p-8"
          >
            <div
              className="mx-auto bg-white shadow-2xl shadow-black/20 dark:shadow-black/70 rounded-sm overflow-hidden"
              style={{ width: PAGE_W * scale, height: sheetH * scale }}
            >
              <iframe
                ref={attachFrame}
                srcDoc={framedHtml}
                title={`${kind === "mou" ? "MoU" : "Proposal"} ${reference}`}
                sandbox="allow-same-origin allow-modals"
                scrolling="no"
                className="bg-white pointer-events-none"
                style={{
                  width: PAGE_W,
                  height: sheetH,
                  border: "none",
                  display: "block",
                  transform: `scale(${scale})`,
                  transformOrigin: "top left",
                }}
              />
            </div>
          </div>
        )}

        <div className="sm:hidden sticky bottom-0 z-10 space-y-2 p-3 border-t border-border bg-card pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <button
            type="button"
            onClick={() => frameRef.current?.contentWindow?.print()}
            disabled={loading || saving}
            className="w-full min-h-[44px] rounded-xl border border-border text-foreground text-xs font-bold disabled:opacity-50"
          >
            Print document
          </button>
          {hasOnePage && (
            <button
              type="button"
              onClick={() => void download(true)}
              disabled={loading || saving}
              className="w-full min-h-[44px] rounded-xl border border-border text-foreground text-xs font-bold disabled:opacity-50"
            >
              {saving ? "Building…" : "Save the one page to send"}
            </button>
          )}
          <div className="grid grid-cols-2 gap-2">
            {onDelete && stored ? (
              <button
                type="button"
                onClick={() => void deleteStored()}
                disabled={deleting || sending || saving || withdrawing}
                className="min-h-[48px] rounded-xl border border-destructive/50 text-destructive bg-destructive/5 text-xs font-bold disabled:opacity-50"
              >
                {deleting ? (kind === "proposal" ? "Discarding…" : "Deleting…") : kind === "proposal" ? "Discard" : "Delete"}
              </button>
            ) : onWithdraw && stored ? (
              <button
                type="button"
                onClick={() => void withdrawStored()}
                disabled={withdrawing || sending || saving || deleting}
                className="min-h-[48px] rounded-xl border border-destructive/50 text-destructive bg-destructive/5 text-xs font-bold disabled:opacity-50"
              >
                {withdrawing ? "Withdrawing…" : "Withdraw"}
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="min-h-[48px] rounded-xl border border-border text-foreground text-xs font-bold"
              >
                Close
              </button>
            )}
            {canSend && stored ? (
              <button
                type="button"
                onClick={() => setShowEmailField(true)}
                disabled={sending || saving}
                className="min-h-[48px] rounded-xl bg-emerald-700 text-white text-xs font-bold disabled:opacity-50"
              >
                Send
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void download()}
                disabled={saving}
                className="min-h-[48px] rounded-xl bg-foreground text-background text-xs font-bold disabled:opacity-50"
              >
                {saving ? "Building…" : "Download"}
              </button>
            )}
          </div>
          {(publicPath || (canSend && stored)) && (
            <div className="flex gap-2">
              {publicPath && (
                <button
                  type="button"
                  onClick={async () => {
                    const url = shareUrl(shareToken);
                    if (!url) return;
                    try {
                      await navigator.clipboard.writeText(url);
                      setNotice("Link copied — paste it to the school.");
                    } catch {
                      setError("Could not copy the link. Please allow clipboard access and try again.");
                    }
                  }}
                  className="flex-1 min-h-[48px] rounded-xl border border-border text-foreground text-xs font-bold"
                >
                  Copy link
                </button>
              )}
              {canSend && stored && (
                <button
                  type="button"
                  onClick={() => void download()}
                  disabled={saving}
                  className="flex-1 min-h-[48px] rounded-xl border border-border text-foreground text-xs font-bold disabled:opacity-50"
                >
                  {saving ? "Building…" : "Download"}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
      <PartnershipConfirm
        open={Boolean(ask)}
        title={
          ask === "withdraw" ? `Withdraw ${reference}?` : kind === "proposal" ? `Discard ${reference}?` : `Delete ${reference}?`
        }
        body={
          ask === "withdraw"
            ? "This MoU is signed. The school's link stops working, then this copy comes off the list."
            : kind === "proposal"
              ? "A proposal is not a contract. Discard it and issue another whenever you need."
              : liveStatus === "signed"
                ? "A signed MoU is a legal record. Withdraw it first."
                : "This MoU is not signed yet. Discard it and issue another if you need to."
        }
        confirmLabel={kind === "proposal" ? "Discard" : "Delete"}
        busy={deleting || withdrawing}
        onCancel={() => {
          if (!deleting && !withdrawing) setAsk(null);
        }}
        onConfirm={() => void runAsk()}
      />
    </BodyPortal>
  );
}
