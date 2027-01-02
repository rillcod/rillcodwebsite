export type Job = { title: string; about: string };

/** The office writes one job on each line: "Online Teacher: teaches live classes". */
export function readJobs(words: string): Job[] {
  return words.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((line) => {
    const at = line.indexOf(':');
    return at < 0 ? { title: line, about: '' } : { title: line.slice(0, at).trim(), about: line.slice(at + 1).trim() };
  }).filter((job) => job.title);
}

const MARK = 'Job application';
export const jobSubject = (title?: string) => (title ? `${MARK}: ${title}` : MARK);
/** Somebody asking for work is not a family, so they never join the parents' contact book. */
export const isJobSubject = (subject: string) => subject.startsWith(MARK) || subject === 'Careers & Recruitment';
