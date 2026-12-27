import { brandContact } from '@/config/brand';

/** Ready messages for WhatsApp groups. Staff fill the blanks and can change any word before sending. */

export interface TplField { key: string; label: string; type?: 'text' | 'date' | 'time'; placeholder?: string; }
export interface NewsletterTpl { id: string; icon: string; title: string; category: string; fields?: TplField[]; build: (v: Record<string, string>) => string; }

export function tplDefaults(fields?: TplField[]): Record<string, string> {
  const vals: Record<string, string> = {};
  const today = new Date();
  for (const f of fields ?? []) {
    if (f.type === 'date') vals[f.key] = today.toISOString().slice(0, 10);
    else if (f.type === 'time') vals[f.key] = '08:00';
    else vals[f.key] = '';
  }
  return vals;
}
function fmtDate(iso: string) { if (!iso) return '________'; try { return new Date(iso + 'T00:00:00').toLocaleDateString('en-NG', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }); } catch { return iso; } }
function fmtTime(t: string) { if (!t) return '________'; const parts = t.split(':'); const h = parseInt(parts[0] ?? '0') || 0; const m = parseInt(parts[1] ?? '0') || 0; return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`; }
function vl(v: Record<string, string>, k: string, fb = '________') { return v[k]?.trim() || fb; }

export const NEWSLETTER_TPLS: NewsletterTpl[] = [
  { id: 'term_open', icon: '🎒', title: 'Welcome Back', category: 'Academic',
    fields: [{ key: 'date', label: 'Resumption date', type: 'date' }],
    build: v => `🎒 *Welcome Back!*\n\nSchool resumes on *${fmtDate(v.date)}*.\n\nPlease make sure your child:\n✅ Gets to school by 7:45 AM\n✅ Has all textbooks and materials ready\n✅ Checks their portal for new schedules\n\n👉 rillcod.com\n\nSee you soon! 🌟` },
  { id: 'term_close', icon: '🏆', title: 'End of Term', category: 'Academic',
    fields: [{ key: 'date', label: 'Next resumption date', type: 'date' }],
    build: v => `🏆 *End of Term — Well Done!*\n\nThe term is over! Report cards are now on the portal.\n\n📋 Check your child's results:\n👉 rillcod.com → My Children → Report Card\n\n🗓 School resumes *${fmtDate(v.date)}*\n\nHave a wonderful holiday! 🌴` },
  { id: 'exam_timetable', icon: '📝', title: 'Exam Notice', category: 'Academic',
    fields: [{ key: 'date', label: 'Exam start date', type: 'date' }, { key: 'time', label: 'Reporting time', type: 'time' }, { key: 'venue', label: 'Venue', placeholder: 'School Hall' }],
    build: v => `📝 *Exams Start ${fmtDate(v.date)}*\n\n⏰ Reporting time: *${fmtTime(v.time)}*\n📍 Venue: *${vl(v, 'venue', 'School Hall')}*\n\n📌 Reminders:\n• No phones in the exam hall\n• Bring your ID and stationery\n• Review all topics on your portal\n\n👉 rillcod.com\n\nGood luck! 💪` },
  { id: 'cbt_exam', icon: '💻', title: 'Online Exam', category: 'Academic',
    fields: [{ key: 'subject', label: 'Subject', placeholder: 'e.g. Computer Studies' }, { key: 'date', label: 'Exam date', type: 'date' }, { key: 'time', label: 'Start time', type: 'time' }, { key: 'duration', label: 'Duration', placeholder: 'e.g. 45 minutes' }],
    build: v => `💻 *Online Exam — ${vl(v, 'subject')}*\n\n📅 Date: *${fmtDate(v.date)}*\n⏰ Start: *${fmtTime(v.time)}*\n⌛ Duration: *${vl(v, 'duration')}*\n\n✅ Charge your device\n✅ Use Wi-Fi\n✅ Log in 10 mins early at rillcod.com\n✅ Don't close the browser during exam\n\nGood luck! 🎯` },
  { id: 'results_ready', icon: '📊', title: 'Results Ready', category: 'Academic',
    build: v => `📊 *Results Are Ready!*\n\nYour child's report card is now on the portal.\n\n📋 See scores, grades, and teacher remarks:\n👉 rillcod.com → My Children → Report Card\n\nQuestions about results? Contact the class teacher.` },
  { id: 'assignment_reminder', icon: '📚', title: 'Assignment Due', category: 'Academic',
    build: v => `📚 *Assignment Due Soon*\n\nYour child has a pending assignment. Please remind them to submit before the deadline.\n\n👉 Log in at rillcod.com to view details and submit.\n\nEarly submission = time for teacher feedback! ✨` },
  { id: 'coding_project', icon: '🖥️', title: 'Coding Project', category: 'Academic',
    fields: [{ key: 'date', label: 'Due date', type: 'date' }],
    build: v => `🖥️ *Coding Project Due ${fmtDate(v.date)}*\n\nSubmission checklist:\n✅ Working code or project link\n✅ Short description of what it does\n✅ Screenshots or demo video\n\n📎 Submit at rillcod.com → Assignments\n\nLate submissions lose 10% per day.\nBuild something amazing! 🚀` },
  { id: 'resumption', icon: '🗓️', title: 'Resumption Reminder', category: 'Academic',
    fields: [{ key: 'date', label: 'Resumption date', type: 'date' }, { key: 'term', label: 'Term', placeholder: 'e.g. Term 2' }],
    build: v => `🗓️ *School Resumes ${fmtDate(v.date)}*\n\n📋 ${vl(v, 'term', 'New Term')}\n⏰ Report by: 7:45 AM\n\nBefore resumption:\n✅ Settle outstanding fees\n✅ Check new schedules on rillcod.com\n✅ Full school uniform\n\nSee you soon! 👋` },
  { id: 'fee_remind', icon: '💰', title: 'Fee Reminder', category: 'Finance',
    build: v => `💰 *Fee Reminder*\n\nSchool fees for this term are due.\n\n💳 Pay now:\n👉 rillcod.com → Billing → Pay Now\n\n⚠️ Unpaid fees may affect exam access.\n\nNeed help? Reply here or contact admin.\n\nThank you! 🙏` },
  { id: 'fee_urgent', icon: '⚠️', title: 'Fee — Final Notice', category: 'Finance',
    build: v => `⚠️ *FINAL NOTICE — Fees Overdue*\n\nOur records show outstanding fees for your child.\n\n🚫 Without payment, your child may be:\n• Barred from exams\n• Suspended from portal access\n\n💳 Pay now:\n👉 rillcod.com → Billing → Pay Now\n\nAlready paid? Send your receipt to admin urgently.` },
  { id: 'payment_confirmed', icon: '✅', title: 'Payment Received', category: 'Finance',
    build: v => `✅ *Payment Received — Thank You!*\n\nYour school fee payment is confirmed.\n\n🧾 Download receipt:\n👉 rillcod.com → Billing → Receipts\n\nAny issues with your balance? Contact admin.\n\nWe appreciate your prompt payment! 🙏` },
  { id: 'scholarship', icon: '🎓', title: 'Scholarship Available', category: 'Finance',
    fields: [{ key: 'date', label: 'Application deadline', type: 'date' }],
    build: v => `🎓 *Scholarship Available*\n\nLimited scholarships are open this term.\n\n📋 Who qualifies:\n• Strong academic results\n• Financial need\n• Good attendance\n\n📝 Apply at admin office or rillcod.com → Support\n📅 Deadline: *${fmtDate(v.date)}*` },
  { id: 'pta_meeting', icon: '👨‍👩‍👧', title: 'PTA Meeting', category: 'Events',
    fields: [{ key: 'date', label: 'Date', type: 'date' }, { key: 'time', label: 'Time', type: 'time' }, { key: 'venue', label: 'Venue', placeholder: 'School Hall' }],
    build: v => `👨‍👩‍👧 *PTA Meeting*\n\n📅 *${fmtDate(v.date)}*\n⏰ ${fmtTime(v.time)}\n📍 ${vl(v, 'venue', 'School Hall')}\n\nAgenda: Term review, upcoming events, fees update\n\nPlease confirm by replying ✅ with your child's name and class.` },
  { id: 'prize_giving', icon: '🏆', title: 'Prize Day / Graduation', category: 'Events',
    fields: [{ key: 'date', label: 'Date', type: 'date' }, { key: 'time', label: 'Time', type: 'time' }, { key: 'venue', label: 'Venue', placeholder: 'School Hall' }],
    build: v => `🏆 *Prize Day & Graduation*\n\n📅 *${fmtDate(v.date)}*\n⏰ ${fmtTime(v.time)}\n📍 ${vl(v, 'venue', 'School Hall')}\n\n🎉 Awards, STEM showcase, student performances & graduation.\n\nArrive 30 mins early. Refreshments served.\n\nCome celebrate! 🎓` },
  { id: 'hackathon', icon: '🚀', title: 'Coding Hackathon', category: 'Events',
    fields: [{ key: 'date', label: 'Event date', type: 'date' }, { key: 'time', label: 'Time', type: 'time' }, { key: 'deadline', label: 'Registration deadline', type: 'date' }],
    build: v => `🚀 *Coding Hackathon!*\n\n📅 *${fmtDate(v.date)}*\n⏰ ${fmtTime(v.time)}\n\n🏅 Prizes for: Best Project, Most Creative, Best Team\n👥 Teams of 2–4 students\n\n📝 Register → rillcod.com → Events\n📅 Registration closes: *${fmtDate(v.deadline)}*\n\nShow off your skills! 💡` },
  { id: 'excursion', icon: '🚌', title: 'School Excursion', category: 'Events',
    fields: [{ key: 'date', label: 'Date', type: 'date' }, { key: 'destination', label: 'Where to?', placeholder: 'e.g. National Museum' }, { key: 'time', label: 'Departure time', type: 'time' }, { key: 'amount', label: 'Fee (₦)', placeholder: 'e.g. 5000' }],
    build: v => `🚌 *School Excursion*\n\n📅 *${fmtDate(v.date)}*\n📍 To: *${vl(v, 'destination')}*\n⏰ Depart: ${fmtTime(v.time)} from school\n${v.amount ? `💰 Fee: ₦${v.amount}\n` : ''}\n📝 Pack light meal & water bottle.\nReturn signed consent form to class teacher.` },
  { id: 'open_day', icon: '📣', title: 'School Event', category: 'Events',
    fields: [{ key: 'event_name', label: 'Event name', placeholder: 'e.g. Open Day' }, { key: 'date', label: 'Date', type: 'date' }, { key: 'time', label: 'Time', type: 'time' }, { key: 'venue', label: 'Venue', placeholder: 'School premises' }],
    build: v => `📣 *${vl(v, 'event_name', 'School Event')}*\n\n📅 *${fmtDate(v.date)}*\n⏰ ${fmtTime(v.time)}\n📍 ${vl(v, 'venue', 'School premises')}\n\nAll students, parents and guardians welcome!\n\nQuestions? Reply here. See you there! 🌟` },
  { id: 'portal_onboarding', icon: '📱', title: 'Portal Setup', category: 'Admin',
    build: v => `📱 *Set Up Your Rillcod Account*\n\nYour child's school account needs setup!\n\n👉 Log in at rillcod.com to:\n• View assignments and grades\n• Pay fees and get receipts\n• Get school updates\n\nNeed help? Reply here or email ${brandContact.email}` },
  { id: 'new_teacher', icon: '👋', title: 'New Teacher', category: 'Admin',
    fields: [{ key: 'teacher_name', label: 'Teacher name', placeholder: 'e.g. Mr. Adamu' }, { key: 'subjects', label: 'Subject(s)', placeholder: 'e.g. Mathematics' }, { key: 'classes', label: 'Class(es)', placeholder: 'e.g. JSS1, JSS2' }],
    build: v => `👋 *New Teacher Alert!*\n\nMeet *${vl(v, 'teacher_name')}* — joining us for *${vl(v, 'subjects')}* (${vl(v, 'classes')}).\n\nPlease give them a warm welcome! 🙌` },
  { id: 'schedule_change', icon: '🔄', title: 'Schedule Change', category: 'Admin',
    fields: [{ key: 'subject', label: 'Subject / Class', placeholder: 'e.g. Computer Studies' }, { key: 'date', label: 'Starting from', type: 'date' }, { key: 'time', label: 'New time', type: 'time' }, { key: 'venue', label: 'New venue', placeholder: 'e.g. Room 4' }],
    build: v => `🔄 *Schedule Change*\n\nStarting *${fmtDate(v.date)}*:\n📖 ${vl(v, 'subject')}\n🕐 New time: *${fmtTime(v.time)}*\n📍 Venue: *${vl(v, 'venue')}*\n\nUpdated timetable on rillcod.com → My Classes\n\nSorry for any inconvenience.` },
  { id: 'emergency', icon: '🚨', title: 'Urgent Notice', category: 'Emergency',
    fields: [{ key: 'details', label: 'What happened?', placeholder: 'Briefly describe the situation' }, { key: 'phone', label: 'Emergency phone', placeholder: 'e.g. 080X XXX XXXX' }],
    build: v => `🚨 *URGENT NOTICE*\n\n${vl(v, 'details', 'Important update from the school.')}\n\nPlease reply with your child's *name and class* to confirm you received this.\n\nFor urgent help, call *${vl(v, 'phone')}*.` },
  { id: 'school_closure', icon: '🔒', title: 'School Closing Early', category: 'Emergency',
    fields: [{ key: 'reason', label: 'Reason', placeholder: 'e.g. heavy rainfall' }, { key: 'time', label: 'Dismissal time', type: 'time' }],
    build: v => `🔒 *School Closing Early*\n\nDue to *${vl(v, 'reason')}*, students are being dismissed at *${fmtTime(v.time)}*.\n\n📍 Pick-up: School main gate\n\nPlease collect your child as soon as possible.` },
  { id: 'health_alert', icon: '🏥', title: 'Health Alert', category: 'Emergency',
    fields: [{ key: 'details', label: 'What is the issue?', placeholder: 'e.g. stomach bug reported in JSS1' }],
    build: v => `🏥 *Health Alert*\n\n${vl(v, 'details', 'A health matter has been reported.')}\n\nPlease:\n• Watch for symptoms\n• Keep unwell children home\n• Ensure good hygiene\n\nWe're taking precautions. Updates to follow.\n\nStay safe! 💚` },
];

export interface ShareableWork {
  id: string; title: string; description: string | null; instructions: string | null; due_date: string | null;
  metadata?: { target_class_name?: string } | null; courses?: { id: string; title: string } | null;
}

/** One piece of home practice as a WhatsApp message. */
export function workMessage(work: ShareableWork): string {
  const due = work.due_date ? new Date(work.due_date).toLocaleDateString('en-NG', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Africa/Lagos' }) : '';
  return [
    `📚 *${work.title}*`,
    work.metadata?.target_class_name && `Class: ${work.metadata.target_class_name}`,
    work.courses?.title && `Course: ${work.courses.title}`,
    due && `Hand in by: ${due}`,
    work.description && `\n${work.description}`,
    work.instructions && `\n*What to do*\n${work.instructions}`,
    '\nOpen rillcod.com and log in to see it and hand it in.',
  ].filter(Boolean).join('\n');
}
