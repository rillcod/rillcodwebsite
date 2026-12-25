"use client";

/**
 * Composing the document before it is issued.
 *
 * Two kinds, and the difference is not cosmetic. A proposal is what you send to
 * get to a rate, so it issues with or without agreed terms and its pitch may be
 * tailored by the AI engine. An MoU is the agreement itself: it requires agreed
 * terms, and no part of it is ever generated — a contract states what was signed,
 * not what a model thought would read well.
 *
 * Issuing renders and stores in one step, so the preview shown here is the
 * document that was archived, under the reference the database assigned.
 */

import { useEffect, useImperativeHandle, useMemo, useState, forwardRef } from "react";
import {
  ArrowPathIcon,
  EnvelopeIcon,
  ExclamationTriangleIcon,
  EyeIcon,
  CheckCircleIcon,
  BuildingOffice2Icon,
  MapPinIcon,
} from "@/lib/icons";
import { PARTNERSHIP_OFFERS, offerPriceLabel, recommendOffer } from "@/lib/partnerships/offers";
import { describeTerms } from "@/lib/partnerships/terms";
import { OFFERABLE_SCHOOL_SHARES, STANDARD_SCHOOL_SHARE_PERCENT } from "@/lib/partnerships/split";
import { liveDocumentOfKind } from "@/lib/partnerships/next-action";
import { termDisplay, useAcademicTerms } from "./useAcademicTerms";
import type { DocumentKind, IssuedDocument, IssuedDocumentRow, SchoolRow, TermsRow } from "./types";
import type { CurriculumView } from "@/lib/partnerships/grouped-tracks";
import type { ProposalStudioConfig } from "@/lib/partnerships/studio-config";
import type { ProposalNarrative } from "@/lib/partnerships/proposal-narrative";
import { canDeletePartnershipDocument } from "@/lib/partnerships/document-discard";
import { removePartnershipDocument } from "./PartnershipDocumentArchive";
import { PartnershipConfirm } from "./PartnershipConfirm";

const INPUT =
  "w-full px-4 py-2.5 bg-muted/40 border border-border rounded-xl text-base sm:text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary transition-colors touch-manipulation";
const LABEL = "block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-2";

export const DEFAULT_VALUE_TITLE = "What a parent would be paying for";
export const DEFAULT_VALUE_KICKER = "What the fee actually buys";
export const DEFAULT_VALUE_BODY =
  "A specialist in the room, every child building something, and finished work to show at the end of term. That is what a parent is paying for — and what they tell the next parent.";
export const DEFAULT_VALUE_NOTE =
  "Your share follows who enrols. How it is released would be written into the agreement before anything is signed.";

export const MAX_TITLE_WORDS = 8;
export const MAX_KICKER_WORDS = 6;
export const MAX_BODY_WORDS = 37;
export const MAX_NOTE_WORDS = 20;

export const MAX_TITLE_CHARS = 50;
export const MAX_KICKER_CHARS = 35;
export const MAX_BODY_CHARS = 185;
export const MAX_NOTE_CHARS = 125;

export const countWords = (text: string): number => {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
};

export const enforceWordLimit = (text: string, maxWords: number): string => {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length <= maxWords) return text;
  let count = 0;
  let inWord = false;
  let cutIndex = text.length;
  for (let i = 0; i < text.length; i++) {
    const isSpace = /\s/.test(text[i]);
    if (!isSpace && !inWord) {
      inWord = true;
      count++;
      if (count > maxWords) {
        cutIndex = i;
        break;
      }
    } else if (isSpace && inWord) {
      inWord = false;
    }
  }
  return text.slice(0, cutIndex).trimEnd();
};

export type ValueSectionCopy = {
  title?: string;
  kicker?: string;
  body?: string;
  note?: string;
};

export type ComposerRedrawPayload = {
  use_ai: boolean;
  scope_to_offer: string | null;
  custom_fee_per_student: number | null;
  cadence?: string | null;
  value_copy: ValueSectionCopy | null;
  stage: "primary" | "secondary" | "both" | null;
  curriculum_view: CurriculumView;
  notes: string | null;
  validity_days: number | null;
  proposed_school_share_percent: number | null;
  commencement: string | null;
  duration_label: string | null;
  illustrative_students: number | undefined;
  studio: ProposalStudioConfig | null;
  narrative: ProposalNarrative | null;
  school_details?: {
    name?: string | null;
    address?: string | null;
    city?: string | null;
    state?: string | null;
    signatory_name?: string | null;
    signatory_role?: string | null;
  };
};

export type ComposerHandle = {
  getRedrawPayload: () => ComposerRedrawPayload;
};

type ComposerProps = {
  school: SchoolRow;
  agreed: TermsRow | null;
  canWrite: boolean;
  canDiscard?: boolean;
  onIssued: (doc: IssuedDocument) => void | Promise<void>;
  onPreview: (doc: IssuedDocument) => void | Promise<void>;
  onRecordTerms: () => void;
  studio?: ProposalStudioConfig | null;
  kind: DocumentKind;
  documents?: IssuedDocumentRow[];
  /** Open the live draft/sent copy instead of writing a second one. */
  onOpenLive?: (doc: IssuedDocumentRow) => void;
  /** After discarding the live copy from this panel. */
  onLiveDiscarded?: () => void | Promise<void>;
};

export const PartnershipDocumentComposer = forwardRef<ComposerHandle, ComposerProps>(
  function PartnershipDocumentComposer(
    {
      school,
      agreed,
      canWrite,
      canDiscard = canWrite,
      onIssued,
      onPreview,
      onRecordTerms,
      studio,
      kind,
      documents = [],
      onOpenLive,
      onLiveDiscarded,
    },
    ref,
  ) {
  const [offerCode, setOfferCode] = useState<string>("");
  const [offerTouched, setOfferTouched] = useState(false);
  const [customFee, setCustomFee] = useState<string>("");
  const [valueTitle, setValueTitle] = useState(DEFAULT_VALUE_TITLE);
  const [valueKicker, setValueKicker] = useState(DEFAULT_VALUE_KICKER);
  const [valueBody, setValueBody] = useState(DEFAULT_VALUE_BODY);
  const [valueNote, setValueNote] = useState(DEFAULT_VALUE_NOTE);
  const [showValueEditor, setShowValueEditor] = useState(false);
  const [stage, setStage] = useState<"primary" | "secondary" | "both">("both");
  // Grouped by default: one weekly visit cannot teach twelve separate years.
  const [curriculumView, setCurriculumView] = useState<CurriculumView>("grouped");
  const [useAI, setUseAI] = useState(false);
  /*
    The exact copy the last preview rendered, held so Issue can reuse it.

    Null means "generate at issue", which is right for a document nobody has
    previewed and right again the moment a setting changes: copy generated
    against a different school, a different stage or different notes is not the
    copy this proposal should carry, and reusing it would be a subtler version
    of the bug this exists to fix.
  */
  const [approvedNarrative, setApprovedNarrative] = useState<ProposalNarrative | null>(null);
  const [validityDays, setValidityDays] = useState("90");
  const [notes, setNotes] = useState("");
  const [proposedSchoolShare, setProposedSchoolShare] = useState(String(STANDARD_SCHOOL_SHARE_PERCENT));
  const [commencementTermId, setCommencementTermId] = useState("");
  const [commencement, setCommencement] = useState("");
  const [durationLabel, setDurationLabel] = useState("");
  const [students, setStudents] = useState("");
  const [recipientEmail, setRecipientEmail] = useState(school.email || "");

  // Vital Party B / School items for MoU and proposal generation
  const [schoolAddress, setSchoolAddress] = useState(school.address || "");
  const [schoolCity, setSchoolCity] = useState(school.city || "");
  const [schoolState, setSchoolState] = useState(school.state || "");
  const [signatoryName, setSignatoryName] = useState(school.contact_person || "");
  const [signatoryRole, setSignatoryRole] = useState("Proprietor / Principal");
  const [schoolLegalName, setSchoolLegalName] = useState(school.name || "");
  const [editingSchoolDetails, setEditingSchoolDetails] = useState(
    () => !school.address?.trim() || !school.contact_person?.trim(),
  );

  // Dynamic session frequency / cadence (e.g. 1 class per week vs 2 classes per week)
  const [customCadence, setCustomCadence] = useState("");

  const [issuing, setIssuing] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [askDiscard, setAskDiscard] = useState(false);
  const [error, setError] = useState("");
  const { terms: academicTerms, current: currentTerm } = useAcademicTerms();

  /*
    A new school resets the composer — a commencement date typed for one school
    has no business riding along to the next.

    Keyed on the school and nothing else. `agreed` used to be in here, and it is
    a fresh object on every refetch: recording terms reloads the school, which
    handed this effect a new identity and wiped the form — the notes, the
    headcount, the commencement date — moments after the user had gone to record
    those very terms. The one field that legitimately follows the agreed rate is
    synced on its own below, off a primitive, so it cannot take the rest with it.
  */
  useEffect(() => {
    const rec = recommendOffer({ studentCount: school.student_count, stage: "both" });
    setOfferCode(rec.offer.code);
    setCustomFee(String(rec.offer.priceFrom));
    setCustomCadence(rec.offer.cadence || "1 class per week");
    setValueTitle(DEFAULT_VALUE_TITLE);
    setValueKicker(DEFAULT_VALUE_KICKER);
    setValueBody(DEFAULT_VALUE_BODY);
    setValueNote(DEFAULT_VALUE_NOTE);
    setOfferTouched(false);
    setStage("both");
    setCurriculumView("grouped");
    setUseAI(false);
    setValidityDays("90");
    setNotes("");
    setCommencementTermId("");
    setCommencement("");
    setDurationLabel("");
    setStudents(school.student_count ? String(school.student_count) : "");
    setRecipientEmail(school.email || "");
    setSchoolAddress(school.address || "");
    setSchoolCity(school.city || "");
    setSchoolState(school.state || "");
    setSignatoryName(school.contact_person || "");
    setSignatoryRole("Proprietor / Principal");
    setSchoolLegalName(school.name || "");
    setEditingSchoolDetails(!school.address?.trim() || !school.contact_person?.trim());
    setError("");
  }, [school.id]);

  // Synchronize with parent school record updates (e.g. if edited via the desk modal)
  useEffect(() => {
    setSchoolAddress(school.address || "");
    setSchoolCity(school.city || "");
    setSchoolState(school.state || "");
    setSignatoryName(school.contact_person || "");
    setSchoolLegalName(school.name || "");
  }, [school.address, school.city, school.state, school.contact_person, school.name]);

  /*
    Approved copy is thrown away the moment the brief behind it changes.

    The words were generated for one school, one stage, one set of notes. Change
    any of those and reusing them would issue a proposal arguing a case that is
    no longer the one being made — which is a quieter version of the bug the
    approved copy exists to prevent. Preview again and the new words are held.
  */
  useEffect(() => {
    setApprovedNarrative(null);
  }, [school.id, stage, notes, useAI, offerCode]);

  // The proposed split follows what was actually agreed, and only that. A
  // primitive dependency, so an unchanged rate re-fetched is not a change.
  useEffect(() => {
    setProposedSchoolShare(
      agreed?.school_share_percent != null
        ? String(agreed.school_share_percent)
        : String(STANDARD_SCHOOL_SHARE_PERCENT),
    );
  }, [agreed?.school_share_percent]);

  const selectedOffer = useMemo(
    () => PARTNERSHIP_OFFERS.find((o) => o.code === offerCode) ?? null,
    [offerCode],
  );

  const recommendation = useMemo(
    () =>
      recommendOffer({
        studentCount: Number(students) || school.student_count,
        stage,
      }),
    [students, school.student_count, stage],
  );

  useEffect(() => {
    if (offerTouched) return;
    setOfferCode(recommendation.offer.code);
  }, [recommendation.offer.code, offerTouched]);

  const liveQuote = useMemo(
    () => liveDocumentOfKind(documents, kind),
    [documents, kind],
  );

  const liveRow = useMemo(
    () =>
      documents.find(
        (d) =>
          d.document_kind === kind &&
          (d.id === liveQuote?.id || d.reference === liveQuote?.reference),
      ) ?? null,
    [documents, kind, liveQuote],
  );

  async function discardLive() {
    if (!liveRow || !canDeletePartnershipDocument(liveRow)) return;
    setDiscarding(true);
    setError("");
    try {
      await removePartnershipDocument(liveRow);
      setAskDiscard(false);
      await onLiveDiscarded?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not discard that copy.");
    } finally {
      setDiscarding(false);
    }
  }

  /**
   * What this proposal cannot say yet, and what each omission costs it.
   *
   * Every one of these silently thins the money page — the sheet a head
   * teacher rereads — and none of them raised anything anywhere before now.
   */
  const gaps = useMemo(() => {
    if (kind !== 'proposal') return [];
    const missing: string[] = [];
    if (!Number(students) && !school.student_count) {
      missing.push('No enrolment for this school, so the uptake table shows illustrative sizes instead of theirs.');
    }
    if (stage === 'primary' && offerCode === 'B2') {
      missing.push('Option B2 assumes SS capstone years, and this school is scoped to primary only.');
    }
    if (offerCode === 'A' && (stage === 'both' || !stage)) {
      missing.push('Option A stops at SS 2, so this quote will not include SS 3.');
    }
    return missing;
  }, [kind, students, school.student_count, stage, offerCode]);

  // An MoU without agreed terms has no fee to state. The API refuses it with a
  // 409; the button refuses it here so nobody has to read a failure to find out.
  const mouBlocked = kind === "mou" && !agreed;

  function payload(preview: boolean, send = false) {
    return {
      school_id: school.id,
      kind,
      preview,
      use_ai: kind === 'proposal' && useAI,
      // The code, not the scope line. B1 and B2 share a scope word for word, so
      // sending it identified two options at once — and the proposal emphasised
      // both, which is the same as emphasising neither.
      scope_to_offer: kind === 'proposal' ? (selectedOffer?.code ?? '') : null,
      custom_fee_per_student: kind === 'proposal' && customFee.trim() ? Number(customFee) : null,
      value_copy: kind === 'proposal' ? {
        title: valueTitle.trim() || undefined,
        kicker: valueKicker.trim() || undefined,
        body: valueBody.trim() || undefined,
        note: valueNote.trim() || undefined,
      } : null,
      stage,
      curriculum_view: curriculumView,
      notes: kind === 'proposal' ? notes.trim() || null : null,
      validity_days: kind === 'proposal' ? Number(validityDays) : null,
      proposed_school_share_percent: kind === 'proposal' ? Number(proposedSchoolShare) : null,
      commencement: kind === 'mou' ? commencement.trim() || null : null,
      duration_label: kind === 'mou' ? durationLabel.trim() || null : null,
      // A proposal uses it for the uptake scenarios on the money page; an MoU
      // uses it to work the agreed fee through to a checkable figure.
      illustrative_students: Number(students) || undefined,
      send_email: !preview && send,
      recipient_email: !preview && send ? recipientEmail.trim() : null,
      cadence: kind === 'proposal' ? (customCadence.trim() || null) : null,
      school_details: {
        name: schoolLegalName.trim() || school.name,
        address: schoolAddress.trim() || null,
        city: schoolCity.trim() || null,
        state: schoolState.trim() || null,
        signatory_name: signatoryName.trim() || null,
        signatory_role: signatoryRole.trim() || null,
      },
      /*
        The copy the last preview came back with, sent so the issue prints it.

        With "tailor with AI" ticked, preview and issue each called the model —
        two generations of the opening, the four benefits and the closing, of
        which only the first was ever read. You approved one proposal and the
        school received another, with no way to notice.

        Cleared whenever a setting that changes the pitch changes, so a stale
        generation cannot outlive the preview it belongs to.
      */
      narrative: preview ? null : approvedNarrative,
    };
  }

  useImperativeHandle(ref, () => ({
    getRedrawPayload: () => {
      const p = payload(false);
      return {
        use_ai: p.use_ai,
        scope_to_offer: p.scope_to_offer,
        custom_fee_per_student: p.custom_fee_per_student,
        cadence: p.cadence,
        value_copy: p.value_copy,
        stage: p.stage,
        curriculum_view: p.curriculum_view,
        notes: p.notes,
        validity_days: p.validity_days,
        proposed_school_share_percent: p.proposed_school_share_percent,
        commencement: p.commencement,
        duration_label: p.duration_label,
        illustrative_students: p.illustrative_students,
        studio: studio ?? null,
        narrative: p.narrative,
        school_details: p.school_details,
      };
    },
  }));

  /** Render it without keeping it, so the whole thing can be read first. */
  async function preview() {
    setPreviewing(true);
    setError('');
    try {
      const res = await fetch('/api/partnerships/documents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload(true)),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not build the preview.');
      // Hold the words that were just rendered, so Issue prints these and not a
      // second, different generation of them.
      setApprovedNarrative(json?.narrative ?? null);
      await onPreview(json as IssuedDocument);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not build the preview.');
    } finally {
      setPreviewing(false);
    }
  }

  async function issue(send: boolean) {
    setIssuing(true);
    setError("");
    try {
      const res = await fetch("/api/partnerships/documents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload(false, send)),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Could not save the document.");
      await onIssued(json as IssuedDocument);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the document.");
    } finally {
      setIssuing(false);
    }
  }

  return (
    <div className="bg-card border border-border rounded-2xl p-6 space-y-5">
      <div>
        <h2 className="text-base font-semibold text-foreground">
          {kind === "mou" ? "Write the MoU" : "Write a proposal"}
        </h2>
        <p className="text-xs text-muted-foreground mt-1">
          {kind === "mou"
            ? "The agreement they sign. It states the rate already on record."
            : "Send this first. Record the deal only after they have read it and picked an option."}
        </p>
      </div>

      {/* Partner School & Signatory Details (Party B) — compact summary when complete, auto-expanded when missing details */}
      <div className="rounded-2xl border border-border bg-muted/25 p-3.5 sm:p-4 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <BuildingOffice2Icon className="w-4 h-4 text-primary shrink-0" />
              <span className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">
                School address and contact
              </span>
              <span className="text-xs font-bold text-foreground truncate">
                · {schoolLegalName || school.name}
              </span>
              {(!schoolAddress.trim() || !signatoryName.trim()) && (
                <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/30 text-[10px] font-bold text-amber-800 dark:text-amber-300">
                  Needs details
                </span>
              )}
            </div>
            {!editingSchoolDetails && (
              <p className="text-[11px] text-muted-foreground mt-1 leading-relaxed">
                {[schoolAddress, schoolCity, schoolState].filter(Boolean).join(", ") || "No address on file"}
                {" · "}
                <span className="font-semibold text-foreground/85">
                  {signatoryName || "Representative not set"}
                </span>
                {signatoryRole ? ` (${signatoryRole})` : ""}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => setEditingSchoolDetails((v) => !v)}
            className="shrink-0 min-h-8 px-2.5 py-1 rounded-lg border border-border bg-card hover:border-primary/40 text-[11px] font-bold text-primary transition-colors"
          >
            {editingSchoolDetails ? "Done" : "Edit"}
          </button>
        </div>

        {editingSchoolDetails && (
          <div className="space-y-3 pt-2 border-t border-border/60">
            <div className="grid gap-3">
              <div>
                <label className={LABEL} htmlFor="school-legal-name">School name</label>
                <input
                  id="school-legal-name"
                  className={INPUT}
                  autoComplete="organization"
                  value={schoolLegalName}
                  onChange={(e) => setSchoolLegalName(e.target.value)}
                  placeholder="Official registered school name"
                />
              </div>
              <div>
                <label className={LABEL} htmlFor="school-address">School address</label>
                <textarea
                  id="school-address"
                  className={INPUT}
                  rows={2}
                  autoComplete="street-address"
                  value={schoolAddress}
                  onChange={(e) => setSchoolAddress(e.target.value)}
                  placeholder="e.g. 12 St. Finbarr's College Road"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className={LABEL} htmlFor="school-city">City / Town</label>
                <input
                  id="school-city"
                  className={INPUT}
                  value={schoolCity}
                  onChange={(e) => setSchoolCity(e.target.value)}
                  placeholder="e.g. Benin City"
                />
              </div>
              <div>
                <label className={LABEL} htmlFor="school-state">State</label>
                <input
                  id="school-state"
                  className={INPUT}
                  value={schoolState}
                  onChange={(e) => setSchoolState(e.target.value)}
                  placeholder="e.g. Edo"
                />
              </div>
              <div>
                <label className={LABEL} htmlFor="school-signatory-name">School representative</label>
                <input
                  id="school-signatory-name"
                  className={INPUT}
                  value={signatoryName}
                  onChange={(e) => setSignatoryName(e.target.value)}
                  placeholder="e.g. Rev. Fr. Emmanuel"
                />
              </div>
              <div>
                <label className={LABEL} htmlFor="school-signatory-role">Position at the school</label>
                <input
                  id="school-signatory-role"
                  className={INPUT}
                  value={signatoryRole}
                  onChange={(e) => setSignatoryRole(e.target.value)}
                  placeholder="e.g. Principal / Proprietor"
                />
                <div className="flex flex-wrap gap-1 mt-1.5">
                  {["Proprietor / Principal", "Head Teacher", "School Director", "Administrator"].map((role) => (
                    <button
                      key={role}
                      type="button"
                      onClick={() => setSignatoryRole(role)}
                      className={`px-2 py-0.5 rounded-md border text-[10px] font-bold transition-colors ${
                        signatoryRole === role
                          ? "border-primary bg-primary/10 text-primary"
                          : "border-border bg-card text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {role}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <p className="text-[11px] text-muted-foreground">
              These details appear on this {kind === "mou" ? "MoU" : "proposal"}. Preview it before saving.
            </p>
          </div>
        )}
      </div>


      {liveQuote && (
        <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 p-4">
          <div className="flex items-start gap-3">
            <ExclamationTriangleIcon className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-foreground">
                {liveQuote.reference ?? "A document"} is already here
              </p>
              <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                {kind === "proposal"
                  ? liveQuote.status === "draft"
                    ? "It is a draft — discard it and write another, or send this copy."
                    : "A proposal is not a contract. Discard it and issue another, or the new send will replace this one."
                  : liveQuote.status === "draft"
                    ? "It is a draft — the school cannot open it. Send that copy, or discard it and write another."
                    : "An unsigned MoU can be discarded and reissued. Sending a new one replaces this copy."}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {onOpenLive && liveRow && (
                  <button
                    type="button"
                    onClick={() => onOpenLive(liveRow)}
                    className="inline-flex min-h-[44px] items-center px-4 rounded-xl bg-foreground text-background text-xs font-bold"
                  >
                    Open {liveQuote.reference ?? "it"}
                  </button>
                )}
                {canDiscard && liveRow && canDeletePartnershipDocument(liveRow) && (
                  <button
                    type="button"
                    onClick={() => setAskDiscard(true)}
                    disabled={discarding}
                    className="inline-flex min-h-[44px] items-center px-4 rounded-xl border border-destructive/50 text-destructive bg-destructive/5 text-xs font-bold disabled:opacity-40"
                  >
                    Discard this {kind === "mou" ? "MoU" : "quote"}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Applies to both kinds: a primary school should not read the SS years,
          and an MoU must not annex years we are not contracting to teach. */}
      <div>
        <span className={LABEL}>Which years does this school run?</span>
        <div className="grid sm:grid-cols-3 gap-2">
          {(
            [
              { v: "both", name: "Primary & secondary", hint: "All twelve years" },
              { v: "primary", name: "Primary only", hint: "Basic 1 to Basic 6" },
              { v: "secondary", name: "Secondary only", hint: "JSS 1 to SS 3" },
            ] as const
          ).map((s) => (
            <button
              key={s.v}
              type="button"
              onClick={() => setStage(s.v)}
              className={`text-left px-3.5 py-3 rounded-xl border text-sm transition-colors touch-manipulation min-h-[44px] flex flex-col justify-center ${
                stage === s.v
                  ? "border-primary bg-primary/10 text-foreground"
                  : "border-border bg-muted/40 text-muted-foreground hover:border-foreground/30"
              }`}
            >
              <span className="font-bold">{s.name}</span>
              <span className="block text-[11px] text-muted-foreground mt-0.5">{s.hint}</span>
            </button>
          ))}
        </div>
      </div>

      {/* The MoU annexes the same plan, so the control belongs to both. */}
      <div>
        <span className={LABEL}>How will the classes be taught?</span>
        <div className="grid sm:grid-cols-2 gap-2">
          {(
            [
              { v: "grouped", name: "In groups", hint: "Best when every class takes it. Four groups, one visit a week" },
              { v: "yearly", name: "Every year on its own", hint: "A separate plan for each class, which needs more teacher time" },
            ] as const
          ).map((o) => (
            <button
              key={o.v}
              type="button"
              aria-pressed={curriculumView === o.v}
              onClick={() => setCurriculumView(o.v)}
              className={`text-left px-3.5 py-3 rounded-xl border text-sm transition-colors touch-manipulation min-h-[44px] flex flex-col justify-center ${
                curriculumView === o.v
                  ? "border-primary bg-primary/10 text-foreground"
                  : "border-border bg-muted/40 text-muted-foreground hover:border-foreground/30"
              }`}
            >
              <span className="font-bold">{o.name}</span>
              <span className="block text-[11px] text-muted-foreground mt-0.5">{o.hint}</span>
            </button>
          ))}
        </div>
      </div>

      {kind === "proposal" ? (
        <div className="space-y-4">
          {/* 1-Tap Smart Commercial Presets + Live Deal Projection */}
          {(() => {
            const enrollNum = Math.max(0, Number(students) || Number(school.student_count) || 0);
            const feeNum = Math.max(0, Number(customFee) || selectedOffer?.priceFrom || 15000);
            const sharePct = Math.max(0, Math.min(100, Number(proposedSchoolShare) || 0));
            const grossTerm = enrollNum * feeNum;
            const schoolTake = Math.round((grossTerm * sharePct) / 100);
            const rillcodNet = grossTerm - schoolTake;
            return (
              <div className="rounded-2xl border border-primary/25 bg-primary/[0.04] p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-black uppercase tracking-wider text-primary">
                    Quick Commercial Presets
                  </span>
                  <span className="text-[11px] text-muted-foreground">
                    1 tap fills fee, cadence &amp; split
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { label: "Standard · ₦15k · 30/70", fee: 15000, share: "30", cadence: "1 class per week" },
                    { label: "High-Volume · ₦10k · 30/70", fee: 10000, share: "30", cadence: "1 class per week" },
                    { label: "Twice Weekly · ₦20k · 30/70", fee: 20000, share: "30", cadence: "2 classes per week" },
                    { label: "Premium STEM · ₦25k · 30/70", fee: 25000, share: "30", cadence: "2 classes per week" },
                  ].map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => {
                        setOfferTouched(true);
                        if (!offerCode && PARTNERSHIP_OFFERS[0]) setOfferCode(PARTNERSHIP_OFFERS[0].code);
                        setCustomFee(String(preset.fee));
                        setProposedSchoolShare(preset.share);
                        setCustomCadence(preset.cadence);
                      }}
                      className="min-h-8 px-2.5 py-1 rounded-lg border border-border bg-card hover:border-primary/50 hover:text-primary text-[11px] font-bold text-foreground transition-colors touch-manipulation"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
                {enrollNum > 0 && (
                  <div className="grid grid-cols-3 gap-2 pt-2 border-t border-border/60">
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Gross / Term</p>
                      <p className="text-sm font-black text-foreground tabular-nums">₦{grossTerm.toLocaleString()}</p>
                    </div>
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">School ({sharePct}%)</p>
                      <p className="text-sm font-black text-emerald-700 dark:text-emerald-300 tabular-nums">₦{schoolTake.toLocaleString()}</p>
                    </div>
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-wider text-primary">Rillcod ({100 - sharePct}%)</p>
                      <p className="text-sm font-black text-primary tabular-nums">₦{rillcodNet.toLocaleString()}</p>
                    </div>
                  </div>
                )}
              </div>
            );
          })()}
          <div className="sm:w-1/2">
            <label className={LABEL} htmlFor="proposal-roll">
              Their enrolment
            </label>
            <input
              id="proposal-roll"
              className={INPUT}
              inputMode="numeric"
              placeholder={school.student_count ? String(school.student_count) : "e.g. 420"}
              value={students}
              onChange={(e) => setStudents(e.target.value)}
            />
            <p className="text-[11px] text-muted-foreground mt-2">
              {school.student_count
                ? "Defaults to the roll on the school's record."
                : "This school has no roll on record — add it so the money page uses their numbers."}
            </p>
          </div>

          <div>
            <span className={LABEL}>Which option to put in front</span>
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => {
                setOfferTouched(true);
                setOfferCode("");
                setCustomFee("");
                setCustomCadence("");
              }}
                className={`w-full text-left px-4 py-3 rounded-xl border text-sm transition-colors touch-manipulation min-h-[44px] ${
                  offerCode === ""
                    ? "border-primary bg-primary/10 text-foreground"
                    : "border-border bg-muted/40 text-muted-foreground hover:border-foreground/30"
                }`}
              >
                <span className="font-bold">Show every option equally</span>
                <span className="block text-[11px] text-muted-foreground mt-0.5">
                  Price A, B1 and B2 without putting one in front.
                </span>
              </button>
              {PARTNERSHIP_OFFERS.map((offer) => (
                <button
                  key={offer.code}
                  type="button"
                  onClick={() => {
                    setOfferTouched(true);
                    setOfferCode(offer.code);
                    setCustomFee(String(offer.priceFrom));
                    setCustomCadence(offer.cadence);
                  }}
                  className={`w-full text-left px-4 py-3 rounded-xl border text-sm transition-colors touch-manipulation min-h-[48px] ${
                    offerCode === offer.code
                      ? "border-primary bg-primary/10 text-foreground"
                      : "border-border bg-muted/40 text-muted-foreground hover:border-foreground/30"
                  }`}
                >
                  <span className="flex flex-wrap items-baseline gap-x-2">
                    <span className="font-semibold">Option {offer.code}</span>
                    <span>{offer.name}</span>
                    {recommendation.offer.code === offer.code && (
                      <span className="text-[10px] font-black uppercase tracking-wider text-emerald-500">
                        Recommended
                      </span>
                    )}
                  </span>
                  <span className="block text-[11px] text-muted-foreground mt-0.5">
                    {offer.scope} · {offerPriceLabel(offer)}
                  </span>
                </button>
              ))}
            </div>
            <p className="text-[11px] text-muted-foreground mt-2 leading-relaxed">
              {recommendation.reason}
              {offerTouched && offerCode !== recommendation.offer.code
                ? " You have overridden that — the document will quote the option you picked."
                : " Override it if you know something the roll does not."}
            </p>
          </div>

          {/* Dynamic Fee & Timetable Cadence Editing for Proposal */}
          {selectedOffer && (
            <div className="rounded-2xl border border-border bg-card p-4 space-y-4 shadow-sm">
              {/* Fee Customisation */}
              <div className="space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
                  <label htmlFor="proposal-custom-fee" className="text-xs font-bold text-foreground">
                    Fee per student per term for Option {selectedOffer.code} (₦)
                  </label>
                  {customFee && Number(customFee) !== selectedOffer.priceFrom ? (
                    <button
                      type="button"
                      onClick={() => setCustomFee(String(selectedOffer.priceFrom))}
                      className="self-start sm:self-auto text-[11px] font-bold text-primary hover:underline py-0.5"
                    >
                      Reset to default (₦{selectedOffer.priceFrom.toLocaleString()})
                    </button>
                  ) : (
                    <span className="text-[10px] text-muted-foreground">
                      Standard catalogue rate: ₦{selectedOffer.priceFrom.toLocaleString()}
                    </span>
                  )}
                </div>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-bold text-muted-foreground">₦</span>
                  <input
                    id="proposal-custom-fee"
                    className={`${INPUT} pl-8 font-semibold min-h-11 text-base sm:text-sm`}
                    inputMode="numeric"
                    placeholder={String(selectedOffer.priceFrom)}
                    value={customFee}
                    onChange={(e) => setCustomFee(e.target.value.replace(/[^0-9]/g, ""))}
                  />
                </div>
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <span className="text-[11px] text-muted-foreground mr-1">Quick amounts:</span>
                  {[10000, 15000, 20000, 25000, 30000].map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => setCustomFee(String(amt))}
                      className={`min-h-9 px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors touch-manipulation ${
                        Number(customFee) === amt
                          ? "bg-primary text-primary-foreground border-primary shadow-sm"
                          : "bg-muted/40 text-muted-foreground border-border hover:border-foreground/30 active:bg-muted"
                      }`}
                    >
                      ₦{(amt / 1000)}k
                    </button>
                  ))}
                </div>
              </div>

              {/* Session Cadence & Timing Flexibility (Once vs Twice a Week) */}
              <div className="pt-3 border-t border-border space-y-2">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                  <label htmlFor="proposal-cadence" className="text-xs font-bold text-foreground">
                    Session Timing & Frequency (Cadence)
                  </label>
                  {customCadence && customCadence !== selectedOffer.cadence ? (
                    <button
                      type="button"
                      onClick={() => setCustomCadence(selectedOffer.cadence)}
                      className="self-start sm:self-auto text-[11px] font-bold text-primary hover:underline py-0.5"
                    >
                      Reset to default ({selectedOffer.cadence})
                    </button>
                  ) : (
                    <span className="text-[10px] text-muted-foreground">
                      Default: {selectedOffer.cadence}
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {[
                    { label: "1 class / week", value: "1 class per week", hint: "Once weekly" },
                    { label: "2 classes / week", value: "2 classes per week", hint: "Twice weekly" },
                    { label: "1 session (2 hrs)", value: "1 session per week (2 hours)", hint: "Club / after-school" },
                  ].map((cad) => {
                    const isSelected = customCadence === cad.value;
                    return (
                      <button
                        key={cad.value}
                        type="button"
                        onClick={() => setCustomCadence(cad.value)}
                        className={`p-2.5 rounded-xl text-xs font-bold border text-left transition-all flex flex-col justify-center min-h-[44px] ${
                          isSelected
                            ? "bg-emerald-500/15 border-emerald-500 text-emerald-800 dark:text-emerald-300 shadow-sm"
                            : "bg-muted/30 border-border/80 text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                        }`}
                      >
                        <span>{cad.label}</span>
                        <span className="text-[10px] font-normal opacity-75">{cad.hint}</span>
                      </button>
                    );
                  })}
                </div>
                <div className="mt-1.5">
                  <input
                    id="proposal-cadence"
                    className={`${INPUT} text-xs`}
                    value={customCadence}
                    onChange={(e) => setCustomCadence(e.target.value)}
                    placeholder="Custom cadence (e.g. 2 sessions per week, 1 hour each)"
                  />
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Customise session cadence. This directly updates the timetable commitment across all proposal cards and options on the PDF.
                </p>
              </div>
            </div>
          )}

          {/* Editable "What the Fee Actually Buys" Section */}
          <div className="rounded-2xl border border-border bg-card p-4 space-y-3 shadow-sm">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <span className="text-xs font-bold text-foreground">
                  What the fee includes
                </span>
                <p className="text-[11px] text-muted-foreground">
                  Edit the explanation families will read in the proposal.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowValueEditor(!showValueEditor)}
                aria-expanded={showValueEditor}
                aria-controls="proposal-wording-editor"
                className="self-start sm:self-auto min-h-11 px-3 rounded-xl border border-border inline-flex items-center text-xs font-semibold text-primary hover:bg-muted"
              >
                {showValueEditor ? "Close wording editor" : "Edit proposal wording"}
              </button>
            </div>

            {!showValueEditor && <p className="text-sm text-muted-foreground whitespace-pre-wrap break-words">{valueBody}</p>}
            {showValueEditor && (
              <div id="proposal-wording-editor" className="space-y-3 pt-2 border-t border-border">
                <div>
                  <div className="flex flex-wrap items-baseline justify-between gap-1 mb-1">
                    <label className={LABEL} htmlFor="value-title">Section Heading</label>
                    <span className={`text-[10px] tabular-nums ${countWords(valueTitle) >= MAX_TITLE_WORDS ? "text-amber-500 font-semibold" : "text-muted-foreground"}`}>
                      {countWords(valueTitle)}/{MAX_TITLE_WORDS} words · {valueTitle.length}/{MAX_TITLE_CHARS} chars
                    </span>
                  </div>
                  <input
                    id="value-title"
                    className={INPUT}
                    maxLength={MAX_TITLE_CHARS}
                    value={valueTitle}
                    onChange={(e) => setValueTitle(enforceWordLimit(e.target.value, MAX_TITLE_WORDS))}
                    placeholder={DEFAULT_VALUE_TITLE}
                  />
                </div>

                <div>
                  <div className="flex flex-wrap items-baseline justify-between gap-1 mb-1">
                    <label className={LABEL} htmlFor="value-kicker">Kicker Tag</label>
                    <span className={`text-[10px] tabular-nums ${countWords(valueKicker) >= MAX_KICKER_WORDS ? "text-amber-500 font-semibold" : "text-muted-foreground"}`}>
                      {countWords(valueKicker)}/{MAX_KICKER_WORDS} words · {valueKicker.length}/{MAX_KICKER_CHARS} chars
                    </span>
                  </div>
                  <input
                    id="value-kicker"
                    className={INPUT}
                    maxLength={MAX_KICKER_CHARS}
                    value={valueKicker}
                    onChange={(e) => setValueKicker(enforceWordLimit(e.target.value, MAX_KICKER_WORDS))}
                    placeholder={DEFAULT_VALUE_KICKER}
                  />
                </div>

                <div>
                  <div className="flex flex-wrap items-baseline justify-between gap-1 mb-1">
                    <label className={LABEL} htmlFor="value-body">What the Fee Buys (Body)</label>
                    <span className={`text-[10px] tabular-nums ${countWords(valueBody) >= MAX_BODY_WORDS ? "text-amber-500 font-bold" : "text-muted-foreground"}`}>
                      {countWords(valueBody)}/{MAX_BODY_WORDS} words (default limit · prevents shift)
                    </span>
                  </div>
                  <textarea
                    id="value-body"
                    rows={2}
                    className={`${INPUT} resize-none`}
                    maxLength={MAX_BODY_CHARS}
                    value={valueBody}
                    onChange={(e) => setValueBody(enforceWordLimit(e.target.value, MAX_BODY_WORDS))}
                    placeholder={DEFAULT_VALUE_BODY}
                  />
                  {countWords(valueBody) >= MAX_BODY_WORDS && (
                    <p className="text-[10px] text-amber-500 font-medium mt-0.5">
                      Word limit reached based on the default layout so the PDF proposal page stays perfectly aligned.
                    </p>
                  )}
                </div>

                <div>
                  <div className="flex flex-wrap items-baseline justify-between gap-1 mb-1">
                    <label className={LABEL} htmlFor="value-note">Share / Settlement Note</label>
                    <span className={`text-[10px] tabular-nums ${countWords(valueNote) >= MAX_NOTE_WORDS ? "text-amber-500 font-bold" : "text-muted-foreground"}`}>
                      {countWords(valueNote)}/{MAX_NOTE_WORDS} words (default limit)
                    </span>
                  </div>
                  <input
                    id="value-note"
                    className={INPUT}
                    maxLength={MAX_NOTE_CHARS}
                    value={valueNote}
                    onChange={(e) => setValueNote(enforceWordLimit(e.target.value, MAX_NOTE_WORDS))}
                    placeholder={DEFAULT_VALUE_NOTE}
                  />
                  {countWords(valueNote) >= MAX_NOTE_WORDS && (
                    <p className="text-[10px] text-amber-500 font-medium mt-0.5">
                      Word limit reached to prevent shifting the money page layout.
                    </p>
                  )}
                </div>

                <div className="flex justify-end pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setValueTitle(DEFAULT_VALUE_TITLE);
                      setValueKicker(DEFAULT_VALUE_KICKER);
                      setValueBody(DEFAULT_VALUE_BODY);
                      setValueNote(DEFAULT_VALUE_NOTE);
                    }}
                    className="min-h-9 inline-flex items-center text-xs font-semibold text-muted-foreground hover:text-foreground touch-manipulation"
                  >
                    Reset to default wording
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Proposed Commercial Split Selector for Proposal */}
          <div className="rounded-2xl border border-border bg-muted/40 p-4 space-y-3 shadow-sm">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-foreground">
                Proposed Revenue Share to School
              </span>
              <span className="text-xs font-mono font-black text-primary">
                School: {proposedSchoolShare}% · Rillcod: {100 - (Number(proposedSchoolShare) || 0)}%
              </span>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Quoted in the financial projections table. Nigerian schools can be offered standard 30%, or negotiated up to 40%/50% or down to 20%/25%.
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-1">
              {/* Derived from the split rule, not typed out here: a hardcoded list
                  eventually gains an option the rule forbids. */}
              {OFFERABLE_SCHOOL_SHARES.map((p) => {
                const isSelected = proposedSchoolShare === String(p.school);
                return (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => setProposedSchoolShare(String(p.school))}
                    className={`min-h-10 sm:min-h-9 p-2.5 rounded-xl border text-xs font-bold text-left transition-all touch-manipulation flex items-center justify-between ${
                      isSelected
                        ? "bg-emerald-500/15 border-emerald-500 text-emerald-800 dark:text-emerald-300"
                        : "bg-muted/30 border-border/80 text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                    }`}
                  >
                    <span>{p.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="sm:w-1/2">
            <label className={LABEL} htmlFor="validity-days">
              Fees stand for
            </label>
            <select
              id="validity-days"
              className={INPUT}
              value={validityDays}
              onChange={(e) => setValidityDays(e.target.value)}
            >
              <option value="30">30 days</option>
              <option value="60">60 days</option>
              <option value="90">90 days</option>
              <option value="180">180 days</option>
              <option value="0">No expiry stated</option>
            </select>
            <p className="text-[11px] text-muted-foreground mt-2">
              Printed as a date on the cover. A quote with no expiry is a quote forever, and these
              are the fees the MoU and then the invoice inherit.
            </p>
          </div>

          <div>
            <label className={LABEL} htmlFor="proposal-notes">
              Context for the pitch (optional)
            </label>
            <textarea
              id="proposal-notes"
              rows={2}
              className={INPUT}
              placeholder="Anything you know that the database does not — who you met, what they worried about."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
            <label className="mt-3 flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                className="mt-1 h-4 w-4 rounded border-border"
                checked={useAI}
                onChange={(e) => setUseAI(e.target.checked)}
              />
              <span>
                <span className="text-sm font-semibold text-foreground">Tailor the pitch with AI</span>
                <span className="block text-[11px] text-muted-foreground mt-0.5 leading-relaxed">
                  Preview first — the words you read are the words that issue. Notes above go into
                  the brief. Photographs and which pages print sit in the panel under this form.
                </span>
              </span>
            </label>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Active Agreed Terms Banner for MoU */}
          {agreed && (
            <div className="rounded-2xl border border-border bg-muted/40 p-4 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                  <CheckCircleIcon className="w-4 h-4 text-emerald-500" />
                  Agreed deal on record
                </span>
                <button
                  type="button"
                  onClick={onRecordTerms}
                  className="min-h-11 px-3 rounded-lg border border-border hover:bg-muted text-foreground text-xs font-bold"
                >
                  Change
                </button>
              </div>
              <p className="text-xs text-foreground font-semibold">
                {describeTerms(agreed)}
              </p>
              <div className="flex flex-wrap items-center gap-2 sm:gap-4 text-[11px] text-muted-foreground pt-1 border-t border-border/60">
                <span>
                  Split:{" "}
                  <strong className="text-foreground">
                    {agreed.rillcod_share_percent ? `${agreed.rillcod_share_percent}% Rillcod` : "100% Flat"}
                  </strong>
                  {" / "}
                  <strong className="text-foreground">
                    {agreed.school_share_percent ? `${agreed.school_share_percent}% School` : "0%"}
                  </strong>
                </span>
                <span>Billing: {agreed.billing_cycle || "Termly"}</span>
              </div>
            </div>
          )}

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className={LABEL} htmlFor="commencement-term">
                Takes effect from
              </label>
              <select
                id="commencement-term"
                className={INPUT}
                value={commencementTermId}
                onChange={(e) => {
                  const id = e.target.value;
                  setCommencementTermId(id);
                  // Dating the agreement off the academic calendar, not off
                  // whatever somebody remembers the next term is called.
                  const picked = academicTerms.find((t) => t.id === id);
                  setCommencement(picked ? termDisplay(picked) : "");
                }}
              >
                <option value="">The next academic term</option>
                {academicTerms.map((t) => (
                  <option key={t.id} value={t.id}>
                    {termDisplay(t)}
                    {t.is_current ? " — current" : ""}
                  </option>
                ))}
              </select>
              {!commencementTermId && (
                <p className="text-[11px] text-muted-foreground mt-2">
                  {currentTerm
                    ? `Currently ${termDisplay(currentTerm)}. Pick a session to name it exactly.`
                    : "Leave as is to word it generally."}
                </p>
              )}
            </div>
            <div>
              <label className={LABEL} htmlFor="duration">
                For a period of
              </label>
              <input
                id="duration"
                className={INPUT}
                placeholder="one academic session"
                value={durationLabel}
                onChange={(e) => setDurationLabel(e.target.value)}
              />
              <div className="flex flex-wrap gap-1.5 mt-2">
                {[
                  "one academic session",
                  "three academic terms",
                  "two academic sessions",
                  "one term pilot",
                ].map((dur) => (
                  <button
                    key={dur}
                    type="button"
                    onClick={() => setDurationLabel(dur)}
                    className={`px-2 py-1 rounded-lg border text-[10px] font-bold transition-colors ${
                      durationLabel === dur
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border bg-muted/40 text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {dur}
                  </button>
                ))}
              </div>
            </div>
          </div>
          <div className="sm:w-1/2">
            <label className={LABEL} htmlFor="illustrative-students">
              Worked example at
            </label>
            <input
              id="illustrative-students"
              className={INPUT}
              inputMode="numeric"
              placeholder="students enrolled"
              value={students}
              onChange={(e) => setStudents(e.target.value)}
            />
            <p className="text-[11px] text-muted-foreground mt-2">
              Used only to work the agreed fee through to a figure both sides can check. Defaults
              to the school’s roll.
            </p>
          </div>

          <p className="text-[11px] text-muted-foreground leading-relaxed border-l-2 border-border pl-3">
            No part of an MoU is generated. It states the terms on record and nothing else.
          </p>
        </div>
      )}

      {kind === "proposal" && gaps.length > 0 && (
        <section aria-label="Proposal details to check" className="rounded-xl border border-amber-500/30 bg-amber-500/5 px-4 py-3">
          <h3 className="text-sm font-semibold text-foreground">
            Check before sending ({gaps.length})
          </h3>
          <ul className="mt-2 space-y-1">
            {gaps.map((g) => (
              <li key={g} className="text-xs text-muted-foreground leading-relaxed">
                · {g}
              </li>
            ))}
          </ul>
        </section>
      )}

      {mouBlocked && (
        <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 p-4">
          <div className="flex items-start gap-3">
            <ExclamationTriangleIcon className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-foreground">
                One step first: what did {school.name} agree to pay?
              </p>
              <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                An MoU is the agreement, so it has to state a fee — and the fee it states is the one
                the invoice will charge. Record the terms and this unlocks immediately. It takes
                about a minute.
              </p>
              {/* The guard stays; the dead end does not. Sending somebody away to
                  find another form is how a correct rule reads as an obstacle. */}
              <button
                type="button"
                onClick={onRecordTerms}
                className="mt-3 inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 py-2 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-semibold transition-colors"
              >
                Record the agreed terms
              </button>
              <p className="text-[11px] text-muted-foreground mt-2">
                When this is saved you can send the MoU.
              </p>
            </div>
          </div>
        </div>
      )}

      {/*
        No address on this form, because nothing is sent from it.

        The field belonged to a button that created the document and emailed it
        in one press. Sending now happens from the document itself, where the
        address is asked for beside the copy that is about to go — which is the
        only place it can be checked against what it is being sent.
      */}

      {error && (
        <p className="text-xs text-destructive flex items-start gap-2">
          <ExclamationTriangleIcon className="w-4 h-4 shrink-0 mt-px" />
          {error}
        </p>
      )}

      {canWrite ? (
        /*
          The two actions stay on screen instead of waiting at the bottom.

          This form is long — kind, offer, stage, split, headcount, commencement,
          notes, recipient — and "Preview MoU" sat under all of it. On a phone
          that is several screens of scrolling to reach the button the whole
          panel exists to serve, and after each edit you scroll down again to see
          the result. Pinned to the bottom of the panel, the document is always
          one tap away, which is what makes previewing before issuing a habit
          rather than an effort.

          Mobile only. The document itself opens as a full-screen overlay, so
          this bar never has to share the column with the pages.

          It clears the dashboard's own bottom bar, and the negative margins
          let it span the panel's padding so the blur reaches both edges.
        */
        <div className="space-y-2.5 sticky md:static bottom-[var(--app-bottom-nav-height)] z-30 -mx-6 -mb-6 md:mx-0 md:mb-0 px-6 md:px-0 pt-3 pb-4 md:pb-0 border-t border-border/60 bg-card/95 md:bg-transparent backdrop-blur-xl md:backdrop-blur-none rounded-b-2xl md:rounded-none">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            {/* Read it first. Issuing consumes a reference and writes a row, and
                both are meant to be permanent — so the preview comes first and
                the commitment second. */}
            <button
              onClick={preview}
              disabled={previewing || issuing || mouBlocked || discarding}
              className="w-full sm:w-auto px-6 py-3 rounded-2xl text-xs sm:text-sm font-black bg-primary hover:bg-primary/90 disabled:opacity-40 disabled:cursor-not-allowed text-primary-foreground shadow-lg shadow-violet-950/30 transition-all flex items-center justify-center gap-2 min-h-[44px] cursor-pointer"
            >
              {previewing ? (
                <ArrowPathIcon className="w-4 h-4 animate-spin" />
              ) : (
                <EyeIcon className="w-4 h-4" />
              )}
              <span>{previewing ? "Building Preview…" : `Preview ${kind === "mou" ? "MoU" : "Proposal"}`}</span>
            </button>

            <button
              onClick={() => void issue(false)}
              disabled={issuing || previewing || mouBlocked || discarding}
              className="w-full sm:w-auto px-5 py-3 rounded-2xl text-xs sm:text-sm font-black bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 disabled:cursor-not-allowed text-white shadow-lg transition-all flex items-center justify-center gap-2 min-h-[44px] cursor-pointer"
            >
              {issuing ? (
                <ArrowPathIcon className="w-4 h-4 animate-spin" />
              ) : (
                <EnvelopeIcon className="w-4 h-4" />
              )}
              <span>
                {issuing
                  ? "Issuing…"
                  : liveQuote
                    ? `Issue (replaces ${liveQuote.reference ?? "the live copy"})`
                    : `Issue the ${kind === "mou" ? "MoU" : "proposal"}`}
              </span>
            </button>
          </div>

          <p className="text-[11px] text-muted-foreground">
            Preview renders it and saves nothing. Issuing stores the document under its reference and opens it — you send it from there, once you have read it.
            {liveQuote
              ? kind === "proposal"
                ? " A new send discards the previous quote."
                : " A new send discards the previous unsigned MoU."
              : ""}
          </p>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground p-3 bg-muted/30 rounded-xl">
          Only administrators can prepare and send MoUs.
        </p>
      )}

      <PartnershipConfirm
        open={askDiscard}
        title={`Discard ${liveQuote?.reference ?? "this copy"}?`}
        body={
          kind === "proposal"
            ? "A proposal is not a contract. Discard it and write another whenever you need."
            : "This MoU is not signed. Discard it and issue another if you need to."
        }
        confirmLabel="Discard"
        busy={discarding}
        onCancel={() => {
          if (!discarding) setAskDiscard(false);
        }}
        onConfirm={() => void discardLive()}
      />
    </div>
  );
});
