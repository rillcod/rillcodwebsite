/**
 * What the assessment form is for: where a child should start. Three things a parent can
 * answer without help, turned into the two levels every lesson already has.
 */
export type StartAnswers = { reading?: string | null; computer?: string | null; coding?: string | null };
export type StartingPoint = { level: 1 | 2; /** For the parent. */ say: string; /** For the teacher. */ tips: string[] };

export const START_QUESTIONS = [
  { key: 'reading', ask: (name: string) => `Can ${name} read alone?`, answers: [['no', 'Not yet'], ['help', 'With help'], ['yes', 'Yes']] },
  { key: 'computer', ask: (name: string) => `Has ${name} used a computer?`, answers: [['no', 'Never'], ['help', 'A few times'], ['yes', 'Often']] },
  { key: 'coding', ask: (name: string) => `Has ${name} done coding before?`, answers: [['no', 'Never'], ['help', 'A little'], ['yes', 'Yes, made things']] },
] as const;

const known = (value: unknown) => ['no', 'help', 'yes'].includes(String(value ?? ''));

/** Null until the parent has answered all three, so an old form is never given a level nobody chose. */
export function startingPoint(a: StartAnswers, hasDevice = true): StartingPoint | null {
  if (!known(a.reading) || !known(a.computer) || !known(a.coding)) return null;
  const level = a.reading === 'yes' && a.computer !== 'no' && (a.coding === 'yes' || (a.coding === 'help' && a.computer === 'yes')) ? 2 : 1;
  const tips = [
    a.reading === 'no' ? 'Read the steps out loud and use pictures.' : a.reading === 'help' ? 'Sit with a friend who reads well.' : '',
    a.computer === 'no' ? 'Start with the mouse and keyboard.' : '',
    a.coding === 'yes' ? 'Has coded before. Give the harder task.' : '',
    hasDevice ? '' : 'No device at home. Give home practice on paper.',
  ].filter(Boolean);
  return {
    level, tips,
    say: level === 2 ? 'Ready for the harder tasks from the first lesson.' : 'Starts from the beginning, one small step at a time.',
  };
}
