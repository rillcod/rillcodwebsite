/**
 * What we promise a school about equipment and about starting money.
 *
 * Every surface a school reads says something about these two things: the
 * proposal, its one-page summary, the MoU, the outreach emails, the WhatsApp
 * messages and the public link. They were written separately, and all of them
 * promised robotics kits we had not bought and a start with nothing paid. Both
 * are promises a school can hold us to, so they are written here once.
 *
 * The position: lessons start on screen. Robot boards join once enough learners
 * have enrolled, at no extra charge. Part of the first term's fees is paid
 * before the first class.
 */
import type { PartnershipTerms } from './terms';

/** Asked for before the first class when a school has not agreed its own figure. */
export const FIRST_TERM_DEPOSIT_PERCENT = 40;

export const EQUIPMENT = {
  label: 'No equipment to buy',
  /** The full position, where there is room for it. */
  full: 'Learners build on screen from the first lesson, on the computers or tablets the school already has. Robot boards join once enrolment reaches a number we agree with you, and they stay ours at no extra charge.',
  /** The same thing where there is room for one line. */
  short: 'Lessons start on screen. Robot boards join once enrolment reaches a number we agree with you, at no extra charge.',
  /** How the MoU states it as an obligation. */
  obligation: 'Software and on-screen practical work from the first session, and robotics boards once enrolment reaches the number both parties agree in writing.',
} as const;

/** Printed under the year-by-year pages, where several builds name a robot. */
export const ROBOT_BUILDS_NOTE =
  'Robot builds are made and tested on screen until robot boards join the lessons.';

export type StartingMoney = {
  label: string;
  body: string;
  /** What the label leaves out, for a page with one line to spare. */
  short: string;
};

/**
 * What is paid before teaching starts, in the words a document prints.
 *
 * An agreed deposit is quoted as agreed. Agreed terms without one mean the
 * school was not asked for one, and the document must not add it afterwards.
 * Only a school still being quoted reads the standard request.
 */
export function startingMoney(
  terms: Pick<PartnershipTerms, 'deposit_amount'> | null | undefined,
  money: (n: number) => string,
): StartingMoney {
  const deposit = Number(terms?.deposit_amount) || 0;
  if (deposit > 0) {
    return {
      label: `Deposit of ${money(deposit)}`,
      short: 'Paid before the first class',
      body: 'Paid before the first class, as recorded in your agreed terms, and taken off the bill.',
    };
  }
  if (terms) {
    return { label: 'No deposit', short: '', body: 'Your agreed terms do not ask for one.' };
  }
  return {
    label: `${FIRST_TERM_DEPOSIT_PERCENT}% before the first class`,
    short: "The rest of the first term's bill is due by the date on the invoice",
    body: `${FIRST_TERM_DEPOSIT_PERCENT}% of the first term's bill, and the rest by the date on the invoice. It is part of the fee.`,
  };
}
