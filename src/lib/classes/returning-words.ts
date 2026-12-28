/** "Ada Obi", "Ada Obi and Bola Ade", "Ada Obi, Bola Ade and 5 others": a person is always named. */
export function sayNames(names: readonly string[], show = 2): string {
  if (names.length === 0) return '';
  if (names.length === 1) return names[0];
  if (names.length <= show) return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  const rest = names.length - show;
  return `${names.slice(0, show).join(', ')} and ${rest} other${rest === 1 ? '' : 's'}`;
}

/** What is known about learners nobody has confirmed yet, and what the teacher is asked. */
export function askIfStillHere(names: readonly string[], lastSession: string | null, thisSession: string) {
  const one = names.length === 1;
  return {
    known: `${sayNames(names)} ${one ? 'was' : 'were'} in this class last session${lastSession ? ` (${lastSession})` : ''}.`,
    ask: `${one ? 'Is this learner' : 'Are they'} still in it for ${thisSession}?`,
  };
}
