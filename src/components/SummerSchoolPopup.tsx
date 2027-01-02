'use client';

import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { toast } from 'sonner';
import Modal from '@/components/ui/Modal';
import { HdQrCode } from '@/components/qr/HdQrCode';
import { downloadHdQrPng, HD_QR_DISPLAY_PX } from '@/lib/qr/hd-qr';
import { SpecialRegisterForm } from '@/components/special-programs/SpecialRegisterForm';
import { SummerSchoolSuccessTicket } from '@/components/summer-school/SummerSchoolSuccessTicket';
import { useSummerSchoolRegistration } from '@/hooks/useSummerSchoolRegistration';
import { useFeaturedSpecialProgram } from '@/hooks/useFeaturedSpecialProgram';
import { brandContact } from '@/config/brand';

interface SummerSchoolPopupProps {
  isOpen: boolean;
  onClose: () => void;
}

export default function SummerSchoolPopup({ isOpen, onClose }: SummerSchoolPopupProps) {
  const { cta, all, open: specialOpen } = useFeaturedSpecialProgram();
  const registerUrl = typeof window !== 'undefined'
    ? `${window.location.origin}${cta.href}`
    : `${brandContact.siteUrl}${cta.href}`;
  const reg = useSummerSchoolRegistration({
    // The same place the programme's own page keeps it, so moving between the two loses nothing.
    lsKey: `rillcod_special_${cta.slug || 'featured'}_draft`,
    receiptInputId: "popup-receipt-upload",
    specialProgramSlug: cta.slug || undefined,
    pricingPage: cta.fees ?? undefined,
    placesLeft: cta.placesLeft,
    ageMin: cta.ageMin,
    ageMax: cta.ageMax,
  });
  const { form, isSuccess, setIsSuccess, successInfo, setAttempted, whatsappGroupLink, resetForm, nextLearner } = reg;


  const downloadQRCode = async () => {
    try {
      await downloadHdQrPng(registerUrl, `rillcod-${cta.slug || "special-programme"}-qr.png`);
      toast.success("Code saved");
    } catch {
      toast.error("Could not download QR code. Try again or copy the link.");
    }
  };

  const handleClose = () => {
    if (isSuccess) {
      setIsSuccess(false);
      resetForm();
    }
    setAttempted(false);
    onClose();
  };

  const copyRegisterLink = () => {
    if (navigator.clipboard) {
      const url = registerUrl;
      navigator.clipboard.writeText(url);
      toast.success("Registration link copied to clipboard!");
    }
  };

  if (!isOpen) return null;

  // A registration form for an intake that has closed would take money and details
  // for a seat that does not exist. But the site intercepts every `/summer-school`
  // link to open this, so returning nothing turns those into dead clicks — and the
  // visitor still wants to enrol. Send them to the pathways that are open.
  if (!specialOpen) {
    return (
      <Modal isOpen onClose={handleClose} title={`${cta.title} is not taking new learners`} size="sm">
          <p className="mb-5 text-sm leading-relaxed text-muted-foreground">
            That intake has finished. These are still open, and they run all year:
          </p>

          <div className="space-y-2.5">
            <Link
              href="/student-registration"
              onClick={handleClose}
              className="group flex items-center justify-between gap-3 rounded-xl border border-border bg-muted/30 p-4 transition-colors hover:border-primary/50 hover:bg-primary/5"
            >
              <span className="min-w-0 text-left">
                <span className="block text-sm font-semibold text-foreground">
                  Register a learner
                </span>
                <span className="mt-1 block text-sm text-muted-foreground">
                  Term classes, online or at a partner school
                </span>
              </span>
              <ArrowRight className="h-4 w-4 shrink-0 text-primary transition-transform group-hover:translate-x-0.5" />
            </Link>
            <Link
              href="/school-registration"
              onClick={handleClose}
              className="group flex items-center justify-between gap-3 rounded-xl border border-border bg-muted/30 p-4 transition-colors hover:border-primary/50 hover:bg-primary/5"
            >
              <span className="min-w-0 text-left">
                <span className="block text-sm font-semibold text-foreground">
                  Bring Rillcod to your school
                </span>
                <span className="mt-1 block text-sm text-muted-foreground">
                  Our teachers and lessons, on your timetable
                </span>
              </span>
              <ArrowRight className="h-4 w-4 shrink-0 text-primary transition-transform group-hover:translate-x-0.5" />
            </Link>
            <Link
              href="/programs"
              onClick={handleClose}
              className="group flex items-center justify-between gap-3 rounded-xl border border-border bg-muted/30 p-4 transition-colors hover:border-primary/50 hover:bg-primary/5"
            >
              <span className="min-w-0 text-left">
                <span className="block text-sm font-semibold text-foreground">
                  See every programme
                </span>
                <span className="mt-1 block text-sm text-muted-foreground">
                  Coding, robotics, AI and data, from primary school to grown-ups
                </span>
              </span>
              <ArrowRight className="h-4 w-4 shrink-0 text-primary transition-transform group-hover:translate-x-0.5" />
            </Link>
          </div>

          <p className="mt-5 text-center text-sm text-muted-foreground">
            Questions? {brandContact.phoneShort} · {brandContact.email}
          </p>
      </Modal>
    );
  }

  return (
    <Modal isOpen onClose={handleClose} title={cta.title} size="lg" closeOnBackdrop={false}>
      {isSuccess && successInfo ? (
        <SummerSchoolSuccessTicket successInfo={successInfo} whatsappGroupLink={whatsappGroupLink} variant="popup" programmeTitle={cta.title}
          dates={[cta.startsLabel, cta.endsLabel].filter(Boolean).join(' to ')}
          learnerAge={form.age ? parseInt(form.age, 10) : null} learnerGrade={form.currentClass || null} onRegisterAnother={nextLearner} />
      ) : (
        <div className="space-y-6">
          <p className="text-sm text-muted-foreground">
            {[cta.startsLabel && `Starts ${cta.startsLabel}`, cta.deadlineLabel && `register before ${cta.deadlineLabel}`].filter(Boolean).join(', ')}{cta.startsLabel || cta.deadlineLabel ? '. ' : ''}
            <Link href={cta.href} onClick={handleClose} className="font-semibold text-primary underline underline-offset-2">See what learners will do</Link>
          </p>
          <SpecialRegisterForm registration={reg} title={cta.title} onlineFee={cta.onlineFeeLabel} onsiteFee={cta.onsiteFeeLabel} ageMin={cta.ageMin} ageMax={cta.ageMax}
            other={all.filter((c) => c.slug !== cta.slug && c.fees?.content.group?.online_only).map((c) => ({ title: c.title, href: c.href, isPrivate: Boolean(c.fees?.content.private), ages: [c.ageMin, c.ageMax] as [number, number] }))[0]} />
          <details className="rounded-xl border border-border px-4">
            <summary className="flex min-h-12 cursor-pointer items-center text-sm font-semibold text-foreground">Share this with another parent</summary>
            <div className="flex flex-col items-center gap-4 pb-4">
              <div className="rounded-xl border border-border bg-white p-3"><HdQrCode id="special-programme-popup-qr" value={registerUrl} size={HD_QR_DISPLAY_PX} /></div>
              <div className="flex w-full max-w-xs gap-2">
                <button type="button" onClick={downloadQRCode} className="min-h-12 flex-1 rounded-xl border border-border text-sm font-semibold text-foreground">Save the code</button>
                <button type="button" onClick={copyRegisterLink} className="min-h-12 flex-1 rounded-xl bg-primary text-sm font-semibold text-primary-foreground">Copy the link</button>
              </div>
            </div>
          </details>
          <p className="text-center text-sm text-muted-foreground">Need help? {brandContact.phone} or {brandContact.email}</p>
        </div>
      )}
    </Modal>
  );
}
