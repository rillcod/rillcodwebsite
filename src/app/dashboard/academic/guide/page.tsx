import { AcademicCapIcon, CheckCircleIcon, ComputerDesktopIcon, SparklesIcon, UserGroupIcon } from '@/lib/icons';
import { AcademicGuideCtas, AcademicGuideHeaderBack } from '@/components/academic/AcademicGuideCtas';

/** Each step takes from the one above it. Nothing is written twice. */
const STEPS = [
  { title: 'Curriculum', who: 'The office', text: 'The office writes each course once: every week, its topic, the activity, the home practice and what to look for.' },
  { title: 'Release', who: 'The system', text: 'A finished course goes to schools before each term by itself, after a day of notice. Until then only the office sees it.' },
  { title: 'Class plan', who: 'The system', text: 'Each class gets its own weeks from the released curriculum, matched to its school’s term dates.' },
  { title: 'Teaching', who: 'The teacher', text: 'The teacher teaches the week, marks who came, and changes examples to suit the class.' },
  { title: 'Marks and results', who: 'The teacher', text: 'Class work, tests and exams feed one result. It reaches families when a person publishes it.' },
];

const SEES = [
  { title: 'The office', text: 'The full curriculum, including changes not yet released.' },
  { title: 'Teachers and school owners', text: 'The released curriculum, and the plan for each of their classes.' },
  { title: 'Students and parents', text: 'The scheme of work: a short list of what the class learns each week, with the child’s progress on top.' },
];

const KINDS = [
  { title: 'Regular School', icon: AcademicCapIcon, text: 'Partner schools. Follows school terms and the week the school started.' },
  { title: 'Online School', icon: ComputerDesktopIcon, text: 'Taught online, with its own classes, dates and results.' },
  { title: 'Special Programme', icon: SparklesIcon, text: 'A bootcamp, holiday programme or short course, with its own start and end dates, result and certificate.' },
];

const BY_ITSELF = [
  'Gives a newly approved school the curriculum most schools already use.',
  'Makes the class plan when a term opens.',
  'Gives a finished course to schools before each term, and tells the office what is missing when it is not finished.',
  'Adds up marks and checks who has earned a certificate.',
];

const BY_A_PERSON = [
  'Writing the curriculum, sending a new course out the first time, and holding one back.',
  'Setting term dates and the week a school starts.',
  'Teaching, marking, and deciding what to change for a class.',
  'Publishing results.',
];

const CARD = 'rounded-2xl border border-border bg-card p-4 sm:p-5';

export default function AcademicOfficeGuidePage() {
  return (
    <main className="mx-auto max-w-5xl space-y-6 p-4 sm:p-6 lg:p-8 mobile-page-root">
      <header>
        <AcademicGuideHeaderBack />
        <h1 className="mt-4 text-2xl font-bold tracking-tight text-foreground sm:text-3xl">How teaching follows the curriculum</h1>
        <p className="mt-2 max-w-3xl text-base leading-7 text-muted-foreground">It is one system. The office writes a course once, and everything else comes from it.</p>
        <AcademicGuideCtas />
      </header>

      <section aria-labelledby="steps" className={CARD}>
        <h2 id="steps" className="text-lg font-bold text-foreground">From curriculum to result</h2>
        <ol className="mt-4 space-y-4">
          {STEPS.map((step, index) => (
            <li key={step.title} className="flex gap-3">
              <span aria-hidden className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-bold text-primary">{index + 1}</span>
              <div className="min-w-0">
                <h3 className="font-semibold text-foreground">{step.title} <span className="text-sm font-normal text-muted-foreground">· {step.who}</span></h3>
                <p className="mt-0.5 text-sm leading-6 text-muted-foreground">{step.text}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="changes" className="rounded-2xl border border-primary/30 bg-primary/5 p-4 sm:p-5">
        <h2 id="changes" className="text-lg font-bold text-foreground">When the office improves a curriculum</h2>
        <p className="mt-2 text-sm leading-6 text-foreground">Classes keep what was released to them until the next release. So the curriculum page can look fuller than a class’s scheme of work. That means newer writing is waiting to be released.</p>
        <p className="mt-2 text-sm leading-6 text-foreground">Before each term, a finished course goes out by itself after a day of notice, unless the office holds it back. After that, better writing for the same topic goes by itself into weeks a class has not reached. A new topic waits for the next term. Weeks already taught, prepared or changed by the teacher stay as they are.</p>
      </section>

      <section aria-labelledby="sees">
        <h2 id="sees" className="text-lg font-bold text-foreground">Who sees what</h2>
        <div className="mt-3 grid gap-3 md:grid-cols-3">
          {SEES.map((item) => (
            <article key={item.title} className={CARD}>
              <h3 className="font-semibold text-foreground">{item.title}</h3>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">{item.text}</p>
            </article>
          ))}
        </div>
      </section>

      <section aria-labelledby="kinds">
        <h2 id="kinds" className="text-lg font-bold text-foreground">Three kinds of class</h2>
        <p className="mt-1 text-sm leading-6 text-muted-foreground">They work the same way but keep their own dates, marks and results. A learner can stay in their school class and join a programme beside it.</p>
        <div className="mt-3 grid gap-3 md:grid-cols-3">
          {KINDS.map((kind) => (
            <article key={kind.title} className={CARD}>
              <kind.icon aria-hidden className="h-6 w-6 text-primary" />
              <h3 className="mt-2 font-semibold text-foreground">{kind.title}</h3>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">{kind.text}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="grid gap-3 md:grid-cols-2">
        {[
          { title: 'The system does this', icon: CheckCircleIcon, items: BY_ITSELF },
          { title: 'A person does this', icon: UserGroupIcon, items: BY_A_PERSON },
        ].map((side) => (
          <article key={side.title} className={CARD}>
            <h2 className="flex items-center gap-2 text-lg font-bold text-foreground"><side.icon aria-hidden className="h-5 w-5 text-primary" /> {side.title}</h2>
            <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-6 text-muted-foreground">
              {side.items.map((item) => <li key={item}>{item}</li>)}
            </ul>
          </article>
        ))}
      </section>
    </main>
  );
}
