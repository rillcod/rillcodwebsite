const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** What finishing will do, in words, before the office agrees to it. */
export function finishWords(title: string, found: { classes: number; learners: number; without_result: number }): string {
  const result = found.without_result
    ? ` ${found.without_result === found.learners ? 'None of them has' : `${found.without_result} of them ${found.without_result === 1 ? 'does not have' : 'do not have'}`} a published result yet. You can still add results after this.`
    : '';
  return `Finish ${title}? This closes ${count(found.classes, 'class', 'classes')} with ${count(found.learners, 'learner', 'learners')}.${result} Learners keep their accounts, lessons and marks, and money owed stays owed. You can open it again.`;
}
