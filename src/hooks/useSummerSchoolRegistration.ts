"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/contexts/auth-context";
import {
  formatWhatsApp,
  isValidWhatsApp,
  suggestEmail,
  fetchActiveSchoolNames,
} from "@/lib/form-helpers";
import { tuitionLabels, getSummerTotalTuition, getSummerDepositAmount } from "@/lib/summer-school/pricing";
import { isAdultOrIndividualGrade } from "@/lib/registration/programme-map";
import { validateEmail } from "@/lib/validation";
import { useKeptForm } from "@/hooks/useKeptForm";
import { isAllowedReceiptFile, receiptAcceptAttribute } from "@/lib/summer-school/receipt-upload";
import { resolveBankTransferSettlement } from "@/lib/summer-school/bank-transfer-amount";
import { allPlans, atPlan, isFree, perWeek, planKey, privateOf, sayPlan, timesAWeek, type LessonTime, type PrivateLessons } from "@/lib/special-programs/private-lessons";
import { abroadRule, atPrice, groupOf, groupPrice, hasAbroadPrice, placeOf, placeOfClock, type Place, restDueOn, type GroupPrice, type SmallGroup } from "@/lib/special-programs/small-group";
import { getSpecialTotalTuition, getSpecialDepositAmount, specialTuitionLabels } from "@/lib/special-programs/types";
import { useIsNativeApp } from "@/hooks/useIsNativeApp";
import { useContactCapture } from "@/hooks/useContactCapture";
import { fetchActionJson } from "@/lib/async-timeout";
import { brandContact } from "@/config/brand";

export type SummerFormState = {
  studentName: string;
  parentName: string;
  phone: string;
  email: string;
  studentPhone: string;
  school: string;
  currentClass: string;
  age: string;
  gender: string;
  preferredMode: string;
  /** "nigeria", "uk" or "abroad". It matters only when a programme has its own price for families elsewhere. */
  lives: string;
  hearAboutUs: string;
  trackInterest: string;
  additionalInfo: string;
  paymentMethod: string;
  paymentPlan: string;
  paymentReference: string;
  transferAmount: string;
  parentConsent: boolean;
  whatsappConsent: boolean;
};

export const EMPTY_SUMMER_FORM: SummerFormState = {
  studentName: "",
  parentName: "",
  phone: "",
  email: "",
  studentPhone: "",
  school: "",
  currentClass: "",
  age: "",
  gender: "",
  preferredMode: "",
  lives: "",
  hearAboutUs: "",
  trackInterest: "all",
  additionalInfo: "",
  paymentMethod: "paystack",
  paymentPlan: "full",
  paymentReference: "",
  transferAmount: "",
  parentConsent: false,
  whatsappConsent: false,
};

export type SummerSuccessInfo = {
  studentName: string;
  parentPhone: string;
  plan: string;
  method: string;
  reference: string;
  paymentVerified?: boolean;
  /** The group was full, so this family waits for a place. Nothing was paid. */
  waiting?: boolean;
  /** They wait for a private lesson time, not for a place in a group. */
  waitingForTime?: boolean;
  /** When the free first lesson is, in words. Nothing was paid. */
  freeLesson?: string;
  parentEmail?: string;
  paymentEmailSent?: boolean;
  paymentEmailError?: string | null;
  amountPaid?: number;
  totalTuition?: number;
  balanceDue?: number;
  /** The day the rest is due, for a family paying by the month. */
  balanceDueOn?: string | null;
  effectivePlan?: string;
};

type UseSummerSchoolRegistrationOptions = {
  lsKey: string;
  receiptInputId?: string;
  specialProgramId?: string;
  specialProgramSlug?: string;
  pricingPage?: {
    online_fee: number;
    onsite_fee: number;
    deposit_percent: number;
    content?: { group?: SmallGroup; private?: PrivateLessons } | null;
  };
  /** Places left when the page was opened. Null when there is no limit. */
  placesLeft?: number | null;
  ageMin?: number;
  ageMax?: number;
};

export function useSummerSchoolRegistration({
  lsKey,
  receiptInputId = "ss-receipt-upload",
  specialProgramId,
  specialProgramSlug,
  pricingPage: pageGiven,
  placesLeft = null,
  ageMin = 8,
  ageMax = 99,
}: UseSummerSchoolRegistrationOptions) {
  const { user, profile } = useAuth();
  const isNativeApp = useIsNativeApp();
  const [typed, setForm] = useState<SummerFormState>(EMPTY_SUMMER_FORM);
  // Private lessons: how many months, which times, and the booking a family is carrying on.
  const lessons = privateOf({ content: pageGiven?.content });
  const [planChosen, setPlanChosen] = useState<string | null>(null);
  const [times, setTimes] = useState<LessonTime[]>([]);
  const [again, setAgain] = useState<{ id: string; child: string; place: Place; until: string; months: number; times: LessonTime[] } | null>(null);
  const [timesGone, setTimesGone] = useState(0);
  /** A family carrying on has had their free lesson. */
  const plans = lessons ? allPlans(lessons).filter((p) => !again || !isFree(p)) : [];
  const plan = lessons ? plans.find((p) => planKey(lessons, p) === planChosen) 
    // A family carrying on starts from the plan they have now.
    ?? (again ? plans.find((p) => p.months === again.months && perWeek(lessons, p) === again.times.length) ?? plans.find((p) => perWeek(lessons, p) === again.times.length) : undefined)
    ?? plans[0] ?? null : null;
  const need = lessons ? perWeek(lessons, plan) : 0;
  /** No free time suits them, so they leave their name and what they would like. */
  const [waitsForTime, setWaitsForTime] = useState(false);
  const [wants, setWants] = useState("");
  const freeLesson = isFree(plan) && !waitsForTime;
  const setPlan = (key: string) => {
    setPlanChosen(key);
    const next = lessons && plans.find((p) => planKey(lessons, p) === key);
    if (lessons && next) setTimes((now) => now.slice(0, perWeek(lessons, next)));
  };
  const listPage = useMemo(() => (pageGiven && plan ? atPlan({ ...pageGiven, content: pageGiven.content ?? {} }, plan) : pageGiven), [pageGiven, plan]);
  const group = groupOf({ content: listPage?.content });
  const quick = Boolean(group.online_only);
  // Each family sees the price for where they live: what they tell us first, then their phone number, then their own clock.
  const [clock, setClock] = useState<Place>("nigeria");
  useEffect(() => { setClock(placeOfClock()); }, []);
  const form = useMemo(() => {
    if (!quick) return typed;
    const phone = typed.phone.trim() ? formatWhatsApp(typed.phone) : "";
    return { ...typed, preferredMode: "Online", lives: again ? again.place : typed.lives || placeOf(phone, clock) };
  }, [typed, quick, again, clock]);
  const place: Place = form.lives === "uk" || form.lives === "abroad" ? form.lives : "nigeria";
  const setPlace = (to: Place) => setForm((p) => ({ ...p, lives: to, transferAmount: "", paymentMethod: "paystack" }));
  const asksCountry = hasAbroadPrice(group) && form.preferredMode === "Online";
  const abroad = asksCountry && Boolean(abroadRule(group, place));
  const [left, setLeft] = useState<number | null>(placesLeft);
  useEffect(() => setLeft(placesLeft), [placesLeft]);
  const full = left === 0 || waitsForTime;
  const [told, setTold] = useState<{ for: string; price: GroupPrice } | null>(null);
  const [loading, setLoading] = useState(false);
  const [bankAccounts, setBankAccounts] = useState<any[]>([]);
  const [isSuccess, setIsSuccess] = useState(false);
  const [successInfo, setSuccessInfo] = useState<SummerSuccessInfo | null>(null);
  const [attempted, setAttempted] = useState(false);
  const [emailHint, setEmailHint] = useState<string | null>(null);
  const [schoolsList, setSchoolsList] = useState<string[]>([]);
  const [focusedSchoolIdx, setFocusedSchoolIdx] = useState<number | null>(null);
  const [uploadingReceipt, setUploadingReceipt] = useState(false);
  const [submitLocked, setSubmitLocked] = useState(false);
  const [whatsappGroupLink, setWhatsappGroupLink] = useState<string | null>(null);

  // The family price is looked up once we know who is asking; until then the page's own price is shown.
  const phoneNow = form.phone.trim() ? formatWhatsApp(form.phone) : "";
  const askable = Boolean(group.family_fee) && !abroad && Boolean(specialProgramSlug) && isValidWhatsApp(phoneNow) && validateEmail(form.email);
  const askKey = askable ? [form.preferredMode, phoneNow, form.email.trim().toLowerCase(), form.studentName.trim().toLowerCase()].join("|") : "";
  useEffect(() => {
    if (!askKey) return;
    const timer = window.setTimeout(() => {
      const [mode, phone, email, student_name] = askKey.split("|");
      fetch("/api/summer-school/price", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ slug: specialProgramSlug, mode, phone, email, student_name }) })
        .then(async (r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (!d) return;
          setLeft(d.left ?? null);
          setTold({ for: askKey, price: { fee: d.fee, usual: d.usual, reason: d.reason } });
        })
        .catch(() => { /* The usual price stays on the screen; the right one is worked out again when they send. */ });
    }, 600);
    return () => window.clearTimeout(timer);
  }, [askKey, specialProgramSlug]);

  /** The price for paying at once, and the one they have chosen. They differ when a programme can be paid by the month. */
  const atOnce = useMemo<GroupPrice | null>(() => {
    if (!listPage || !form.preferredMode) return null;
    if (told && told.for === askKey) return told.price;
    return groupPrice({ ...listPage, content: { group } }, { mode: form.preferredMode, place });
  }, [listPage, form.preferredMode, place, told, askKey, group]);
  const byMonth = useMemo(() => (listPage && group.pay_monthly && form.preferredMode ? groupPrice({ ...listPage, content: { group } }, { mode: form.preferredMode, place, monthly: true }) : null), [listPage, form.preferredMode, place, group]);
  const price = byMonth && form.paymentPlan === "installment" ? byMonth : atOnce;
  const monthly = useMemo(() => {
    if (!listPage || !byMonth || !atOnce) return null;
    const now = getSpecialDepositAmount(atPrice(listPage, byMonth, form.preferredMode), form.preferredMode);
    return now < byMonth.fee ? { term: atOnce.fee, now, later: byMonth.fee - now, due: restDueOn(listPage) } : null;
  }, [listPage, byMonth, atOnce, form.preferredMode]);
  const pricingPage = useMemo(() => (listPage && price ? atPrice(listPage, price, form.preferredMode) : listPage), [listPage, price, form.preferredMode]);

  const tuition = pricingPage
    ? specialTuitionLabels(pricingPage, form.preferredMode)
    : tuitionLabels(form.preferredMode);

  const tuitionNumbers = useMemo(() => {
    if (!form.preferredMode) return null;
    if (pricingPage) {
      const total = getSpecialTotalTuition(pricingPage, form.preferredMode);
      const deposit = getSpecialDepositAmount(pricingPage, form.preferredMode);
      const depositPercent = Number(pricingPage.deposit_percent) || 50;
      const suggested = form.paymentPlan === "installment" ? deposit : total;
      return { total, deposit, depositPercent, suggested };
    }
    const total = getSummerTotalTuition(form.preferredMode);
    const deposit = getSummerDepositAmount(form.preferredMode);
    return { total, deposit, depositPercent: 50, suggested: form.paymentPlan === "installment" ? deposit : total };
  }, [pricingPage, form.preferredMode, form.paymentPlan]);

  const bankTransferSettlement = useMemo(() => {
    if (form.paymentMethod !== "bank_transfer" || !tuitionNumbers) return null;
    return resolveBankTransferSettlement({
      totalTuition: tuitionNumbers.total,
      declaredAmount: form.transferAmount,
      selectedPlan: form.paymentPlan,
      depositPercent: tuitionNumbers.depositPercent,
    });
  }, [form.paymentMethod, form.transferAmount, form.paymentPlan, tuitionNumbers]);

  const bankTransferAmountOk =
    form.paymentMethod !== "bank_transfer" || bankTransferSettlement?.ok === true;

  // A grown-up registers for themselves, so their own name is the contact name.
  const isAdult = isAdultOrIndividualGrade(form.currentClass);
  const contactName = (isAdult ? form.studentName : form.parentName).trim();

  /** What still needs an answer, each beside its own box. */
  const problems = useMemo(() => {
    const p: Partial<Record<keyof SummerFormState, string>> = {};
    const age = parseInt(form.age, 10);
    if (again) return p;
    if (!form.studentName.trim()) p.studentName = "Type the learner's full name.";
    if (!quick && !form.currentClass) p.currentClass = "Choose the class.";
    if (!form.age) p.age = "Type the learner's age.";
    else if (!(age >= ageMin && age <= ageMax)) p.age = `This programme is for ages ${ageMin} to ${ageMax}.`;
    if (!quick && !form.gender) p.gender = "Choose one.";
    if (!isAdult && !form.parentName.trim()) p.parentName = "Type the parent's or guardian's name.";
    if (!form.phone.trim()) p.phone = "Type a phone number.";
    else if (!isValidWhatsApp(formatWhatsApp(form.phone))) p.phone = "Check this number. A Nigerian number has 11 digits, such as 08012345678.";
    if (form.studentPhone.trim() && !isValidWhatsApp(formatWhatsApp(form.studentPhone))) p.studentPhone = "Check this number, or leave it empty.";
    if (!form.email.trim()) p.email = "Type an email. The login details are sent there.";
    else if (!validateEmail(form.email)) p.email = "This email does not look complete.";
    if (!form.preferredMode) p.preferredMode = "Choose how the learner will attend.";
    if (asksCountry && !form.lives) p.lives = "Choose one.";
    if (!form.parentConsent) p.parentConsent = "Please tick this to go on.";
    if (!isNativeApp && !full && !freeLesson && form.paymentMethod === "bank_transfer") {
      if (!bankTransferAmountOk) p.transferAmount = "Type the amount you sent.";
      if (!form.paymentReference.trim()) p.paymentReference = "Add your receipt, or type the transfer reference.";
    }
    return p;
  }, [form, isAdult, ageMin, ageMax, isNativeApp, bankTransferAmountOk, asksCountry, full, quick, again, freeLesson]);
  const timesReady = !lessons || waitsForTime || times.length === need;
  const canSubmit = Object.keys(problems).length === 0 && !uploadingReceipt && timesReady;

  const getCapturePayload = useCallback(() => ({
    parentName: contactName,
    email: form.email,
    phone: form.phone,
    studentName: form.studentName,
    school: form.school,
    currentClass: form.currentClass,
    age: form.age,
    gender: form.gender,
    preferredSchedule: form.preferredMode,
    hearAboutUs: form.hearAboutUs,
    studentPhone: form.studentPhone,
    paymentMethod: form.paymentMethod,
    paymentPlan: form.paymentPlan,
  }), [form, contactName]);

  const { scheduleCapture, captureOnBlur, captureSubmitted, capturePaymentStarted } = useContactCapture({
    formType: 'special_program',
    programSlug: specialProgramSlug,
    getPayload: getCapturePayload,
    enabled: !isSuccess,
  });

  const { kept: restored, forget } = useKeptForm(lsKey, form, {
    restore: (old) => setForm((prev) => ({ ...prev, ...old, parentConsent: false })),
    typed: (f) => Boolean(f.studentName?.trim() || f.phone?.trim() || f.email?.trim()),
    leaveOut: ["parentConsent"],
    off: isSuccess,
  });

  useEffect(() => {
    if (profile) {
      setForm((prev) => ({
        ...prev,
        parentName: prev.parentName || profile.full_name || "",
        email: prev.email || profile.email || user?.email || "",
        phone: prev.phone || profile.phone || "",
      }));
    }
  }, [profile, user]);

  const filledFor = useRef("");
  useEffect(() => {
    if (form.paymentMethod !== "bank_transfer" || !tuitionNumbers) return;
    const ours = filledFor.current;
    filledFor.current = String(tuitionNumbers.suggested);
    setForm((prev) => {
      // An amount we filled in follows the price; one the family typed is theirs.
      if (prev.transferAmount.trim() && prev.transferAmount !== ours) return prev;
      return { ...prev, transferAmount: String(tuitionNumbers.suggested) };
    });
  }, [form.paymentMethod, form.paymentPlan, form.preferredMode, tuitionNumbers?.suggested]);

  useEffect(() => {
    const supabase = createClient();
    supabase
      .from("payment_accounts")
      .select("bank_name, account_number, account_name, label")
      .eq("is_active", true)
      .in("owner_type", ["rillcod", "global"])
      .then(({ data }) => {
        setBankAccounts(
          data?.length
            ? data
            : [{
              bank_name: brandContact.bankAccount.bankName,
              account_number: brandContact.bankAccount.accountNumber,
              account_name: brandContact.bankAccount.accountName,
              label: "Corporate Operations",
            }]
        );
      });
    fetchActiveSchoolNames(supabase).then(setSchoolsList);
  }, []);

  useEffect(() => {
    if (!isSuccess || !specialProgramSlug) return;
    fetch(`/api/summer-school/whatsapp-group?programme=${encodeURIComponent(specialProgramSlug)}`)
      .then((r) => r.json())
      .then((d) => { if (d.link) setWhatsappGroupLink(d.link); })
      .catch(() => { /* The button is simply not shown. */ });
  }, [isSuccess, specialProgramSlug]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value, type } = e.target as HTMLInputElement;
    if (type === "checkbox") {
      const { checked } = e.target as HTMLInputElement;
      setForm((prev) => ({ ...prev, [name]: checked }));
      return;
    }
    if (name === "email") setEmailHint(null);
    setForm((prev) => ({ ...prev, [name]: value }));
    scheduleCapture(name);
  };

  const handlePhoneBlur = () => {
    if (form.phone) setForm((prev) => ({ ...prev, phone: formatWhatsApp(prev.phone) }));
    captureOnBlur();
  };

  const handleStudentPhoneBlur = () => {
    if (form.studentPhone) setForm((prev) => ({ ...prev, studentPhone: formatWhatsApp(prev.studentPhone) }));
    captureOnBlur();
  };

  const handleEmailBlur = () => {
    if (form.email) setEmailHint(suggestEmail(form.email));
    else setEmailHint(null);
    captureOnBlur();
  };

  const handleReceiptUpload = async (file: File) => {
    if (!file.type.startsWith("image/") && !isAllowedReceiptFile(file)) {
      toast.error("Please upload a receipt image (PNG, JPG, HEIC) or PDF.");
      return;
    }
    setUploadingReceipt(true);
    const toastId = toast.loading("Uploading receipt...");
    try {
      const body = new FormData();
      body.append("file", file);
      if (form.paymentReference && form.paymentReference.startsWith("http")) {
        body.append("previousUrl", form.paymentReference);
      }
      const { response, data } = await fetchActionJson<{ error: string; url: string }>(
        "/api/summer-school/receipt",
        { method: "POST", body },
        "The upload is taking longer than expected. Please try again.",
      );
      if (!response.ok || typeof data.url !== "string") {
        if (response.status >= 500) console.error("Receipt upload failed", { status: response.status, data });
        toast.error(response.status < 500 && typeof data.error === "string" ? data.error : "We could not upload the receipt. Please try again.", { id: toastId });
        return;
      }
      setForm((prev) => ({ ...prev, paymentReference: data.url ?? '' }));
      toast.success("Receipt uploaded successfully!", { id: toastId });
    } catch (err: unknown) {
      console.error("Receipt upload request failed", err);
      toast.error(err instanceof Error && err.message.includes("taking longer") ? err.message : "We could not upload the receipt. Check your connection and try again.", { id: toastId });
    } finally {
      setUploadingReceipt(false);
    }
  };

  const handleReceiptRemove = async () => {
    if (!form.paymentReference || !form.paymentReference.startsWith("http")) return;

    const toastId = toast.loading("Removing receipt screenshot...");
    try {
      const { response, data } = await fetchActionJson<{ error: string }>(
        `/api/summer-school/receipt?url=${encodeURIComponent(form.paymentReference)}`,
        { method: "DELETE" },
        "Removing the receipt is taking longer than expected. Please try again.",
      );
      if (!response.ok) {
        if (response.status >= 500) console.error("Receipt removal failed", { status: response.status, data });
        toast.error(response.status < 500 && typeof data.error === "string" ? data.error : "We could not remove the receipt. Please try again.", { id: toastId });
        return;
      }

      setForm((prev) => ({ ...prev, paymentReference: "" }));
      toast.success("Receipt screenshot removed successfully!", { id: toastId });
    } catch (err: unknown) {
      console.error("Receipt remove error:", err);
      toast.error(err instanceof Error && err.message.includes("taking longer") ? err.message : "We could not remove the receipt. Check your connection and try again.", { id: toastId });
    }
  };

  const resetForm = useCallback(() => {
    setForm(EMPTY_SUMMER_FORM);
    setAttempted(false);
    setEmailHint(null);
  }, []);

  const clearDraft = useCallback(() => {
    forget();
    resetForm();
  }, [forget, resetForm]);

  /** A brother or sister next: the parent's details stay, only the child's are asked again. */
  const nextLearner = useCallback(() => {
    forget();
    setForm((prev) => ({
      ...EMPTY_SUMMER_FORM,
      parentName: prev.parentName,
      phone: prev.phone,
      email: prev.email,
      preferredMode: prev.preferredMode,
      lives: prev.lives,
      whatsappConsent: prev.whatsappConsent,
    }));
    setTimes([]);
    setAgain(null);
    setAttempted(false);
    setEmailHint(null);
    setSuccessInfo(null);
    setIsSuccess(false);
  }, [forget]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (uploadingReceipt || submitLocked) {
      toast.error(uploadingReceipt
        ? "Please wait for your receipt upload to finish."
        : "Your registration is already being submitted.");
      return;
    }
    if (!canSubmit) {
      setAttempted(true);
      return;
    }
    setLoading(true);
    setSubmitLocked(true);
    // A family joining the waiting list owes nothing, so they are not saved as somebody about to pay.
    if (!full && !freeLesson) captureSubmitted();
    try {
      const effectivePaymentMethod = isNativeApp ? "paystack" : form.paymentMethod;
      const consentNotes = `[Parental Consent: Yes] [WhatsApp Opt-in: ${form.whatsappConsent ? "Yes" : "No"}]`;
      const fullNotes = `[Plan: ${form.paymentPlan}] [Method: ${effectivePaymentMethod}] ${form.paymentReference ? `[Ref: ${form.paymentReference}]` : ""} ${consentNotes} ${form.additionalInfo}`;

      const { response, data } = await fetchActionJson<{
        error: string;
        paymentUrl: string;
        paymentEmailSent: boolean;
        paymentEmailError: string;
        effectivePlan: string;
        reference: string;
        amountPaid: number;
        totalTuition: number;
        balanceDue: number;
        balanceDueOn: string | null;
        full: boolean;
        places_left: number | null;
        waiting: boolean;
        times_gone: boolean;
        free_lesson: string;
      }>("/api/summer-school", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          student_name: form.studentName,
          parent_name: contactName,
          parent_phone: formatWhatsApp(form.phone),
          parent_email: form.email.trim(),
          student_phone: form.studentPhone.trim() ? formatWhatsApp(form.studentPhone) : "",
          school: form.school || undefined,
          current_class: form.currentClass || undefined,
          age: parseInt(form.age, 10),
          gender: form.gender,
          preferred_mode: form.preferredMode,
          hear_about_us: form.hearAboutUs || undefined,
          additional_info: fullNotes.trim(),
          payment_method: effectivePaymentMethod,
          payment_plan: form.paymentPlan,
          payment_reference: form.paymentReference || undefined,
          transfer_amount: form.paymentMethod === "bank_transfer" ? form.transferAmount : undefined,
          // A family carrying on agreed when they first joined, and the server checks that booking.
          parent_consent: form.parentConsent || Boolean(again),
          whatsapp_consent: form.whatsappConsent,
          lives: place,
          waiting_list: full,
          months: plan?.months,
          per_week: plan ? need : undefined,
          times: lessons && !waitsForTime ? times : undefined,
          wants: waitsForTime ? [plan && !isFree(plan) && lessons ? `${sayPlan(plan)}, ${timesAWeek(need)}` : "", wants.trim()].filter(Boolean).join(". ") : undefined,
          again: again?.id,
          is_app_enrolment: isNativeApp,
          special_program_id: specialProgramId || undefined,
          special_program_slug: specialProgramSlug || undefined,
        }),
      }, "Registration is taking longer than expected. Your draft is saved, so please try again.");
      if (!response.ok) {
        if (data.times_gone) { setTimes([]); setTimesGone((n) => n + 1); }
        if (data.full) setLeft(0);
        else if (data.places_left !== undefined) setLeft(data.places_left);
        if (response.status >= 500) console.error("Summer registration failed", { status: response.status, data });
        toast.error(response.status < 500 && typeof data.error === "string"
          ? data.error
          : "We could not complete registration just now. Your draft is saved; please try again.");
        return;
      }

      if (data.free_lesson) {
        forget();
        setSuccessInfo({ studentName: form.studentName, parentPhone: form.phone, plan: "", method: "", reference: "", freeLesson: data.free_lesson });
        setIsSuccess(true);
        return;
      }

      if (data.waiting) {
        forget();
        setSuccessInfo({ studentName: form.studentName, parentPhone: form.phone, plan: "", method: "", reference: "", waiting: true, waitingForTime: waitsForTime });
        setWaitsForTime(false);
        setWants("");
        setIsSuccess(true);
        return;
      }

      const paymentEmailFailed = data.paymentEmailSent !== true;
      if (paymentEmailFailed && data.paymentEmailError) {
        console.warn("Registration payment email was not delivered", data.paymentEmailError);
      }
      const savedRegistration: SummerSuccessInfo = {
        studentName: form.studentName || again?.child || "",
        parentPhone: form.phone,
        plan: data.effectivePlan || form.paymentPlan,
        method: effectivePaymentMethod,
        reference: typeof data.reference === "string" ? data.reference : "Registration saved",
        parentEmail: form.email.trim().toLowerCase(),
        paymentEmailSent: data.paymentEmailSent === true,
        paymentEmailError: paymentEmailFailed
          ? "Registration is saved, but the payment email has not arrived yet. Use Resend or contact support for help."
          : null,
        amountPaid: typeof data.amountPaid === "number" ? data.amountPaid : undefined,
        totalTuition: typeof data.totalTuition === "number" ? data.totalTuition : undefined,
        balanceDue: typeof data.balanceDue === "number" ? data.balanceDue : undefined,
        balanceDueOn: data.balanceDueOn ?? null,
        effectivePlan: typeof data.effectivePlan === "string" ? data.effectivePlan : form.paymentPlan,
      };

      if (data.paymentUrl && !isNativeApp) {
        // What was typed stays on this device until the payment is confirmed, in case they come back.
        capturePaymentStarted();
        toast.message("Opening the payment page…");
        window.location.href = data.paymentUrl;
        return;
      }
      forget();

      if (effectivePaymentMethod === "paystack" && !isNativeApp) {
        setSuccessInfo(savedRegistration);
        setIsSuccess(true);
        toast.warning(data.paymentEmailSent === true
          ? "Registration saved. We emailed you a secure payment link."
          : "Registration saved. Use Resend on the confirmation screen to request a payment link.");
        return;
      }

      setSuccessInfo(savedRegistration);
      setIsSuccess(true);
      if (isNativeApp && data.paymentEmailSent !== true) {
        toast.warning("Registration saved, but the payment email was not delivered. Use Resend on the confirmation screen.");
      } else {
        toast.success(
          isNativeApp
            ? "Registration saved. Check your email for the next step."
            : effectivePaymentMethod === "bank_transfer"
              ? form.paymentReference.startsWith("http")
                ? "Registration submitted with receipt. We'll verify your payment shortly."
                : "Registration submitted. We'll verify your bank transfer shortly."
              : "Registration submitted successfully.",
        );
      }
      if (effectivePaymentMethod === "bank_transfer" && data.paymentEmailSent !== true) {
        toast.warning("Registration saved, but the confirmation email could not be sent. Keep your reference and contact support if needed.");
      }
    } catch (err: unknown) {
      console.error("Summer registration request failed", err);
      toast.error(err instanceof Error && err.message.includes("taking longer")
        ? err.message
        : "We could not reach the registration service. Your draft is saved; check your connection and try again.");
    } finally {
      setLoading(false);
      setSubmitLocked(false);
    }
  };

  return {
    form,
    setForm,
    loading,
    bankAccounts,
    isSuccess,
    setIsSuccess,
    successInfo,
    setSuccessInfo,
    attempted,
    setAttempted,
    emailHint,
    setEmailHint,
    schoolsList,
    focusedSchoolIdx,
    setFocusedSchoolIdx,
    uploadingReceipt,
    restored,
    whatsappGroupLink,
    tuition,
    tuitionNumbers,
    quick,
    slug: specialProgramSlug ?? "",
    lessons,
    plan,
    plans,
    setPlan,
    need,
    freeLesson,
    times,
    setTimes,
    timesGone,
    again,
    setAgain,
    /** The page's own group, before a plan is chosen. */
    pageGroup: groupOf({ content: pageGiven?.content }),
    waitsForTime,
    setWaitsForTime,
    wants,
    setWants,
    monthly,
    group,
    price,
    asksCountry,
    abroad,
    place,
    setPlace,
    left,
    full,
    bankTransferSettlement,
    canSubmit,
    handleChange,
    handlePhoneBlur,
    handleStudentPhoneBlur,
    handleEmailBlur,
    handleReceiptUpload,
    handleReceiptRemove,
    handleSubmit,
    resetForm,
    clearDraft,
    nextLearner,
    isAdult,
    isNativeApp,
    problems,
    receiptInputId,
    receiptAccept: receiptAcceptAttribute(),
  };
}
