/** What each ready-made function does, in the words a new learner knows. */
const JOBS: Record<string, string> = {
  print: 'shows it on the screen', input: 'asks a question and waits for the answer', len: 'counts how many there are', int: 'turns it into a whole number', float: 'turns it into a number with a point',
  str: 'turns it into words', range: 'gives the numbers to count through', sum: 'adds them all up', max: 'finds the biggest', min: 'finds the smallest', round: 'makes the number shorter', abs: 'takes the minus away',
  sorted: 'gives them back in order', type: 'says what kind of thing it is', list: 'makes a list', dict: 'makes names with values', set: 'keeps one of each', open: 'opens a file', enumerate: 'gives each one its number', zip: 'puts two lists side by side',
};
const OF_A_THING: Record<string, string> = {
  append: 'adds one more to the end', insert: 'puts one in at this place', remove: 'takes this one out', pop: 'takes one out and gives it to you', sort: 'puts them in order', reverse: 'turns the order round', count: 'counts how many times it is there',
  index: 'finds its place', extend: 'adds all of these to the end', clear: 'takes everything out', keys: 'gives the names', values: 'gives the values', items: 'gives each name with its value', get: 'looks it up, and does not stop if it is missing',
  upper: 'makes capital letters', lower: 'makes small letters', title: 'makes each word start with a capital', strip: 'cuts empty space off the ends', split: 'cuts it into pieces', join: 'joins the pieces', replace: 'changes one part for another',
  startswith: 'checks how it begins', endswith: 'checks how it ends', isdigit: 'checks that it is only numbers', format: 'puts the values into the words', randint: 'picks a whole number by chance', choice: 'picks one by chance', shuffle: 'mixes the order',
  read: 'reads all of the file', readlines: 'reads the file line by line', write: 'puts words in the file', close: 'closes the file', sleep: 'waits',
};

/**
 * The functions on one line of the learner's own program and the job each one does, in the order Python does them:
 * the inside one goes first. Functions the learner wrote are found in the program. Unknown ones are left out, not guessed.
 */
export function functionJobs(line: string, code = ''): Array<{ name: string; job: string }> {
  // Words in quotes and notes after # are not code. The length stays the same so brackets still match.
  const bare = line.replace(/(["'])(?:\\.|(?!\1).)*\1|#.*$/g, (words) => '_'.repeat(words.length));
  if (/^\s*(?:def|class)\s/.test(bare)) return [];
  const found: Array<{ name: string; job: string; done: number }> = [];
  for (const call of bare.matchAll(/(\.?)\b([A-Za-z_]\w*)\s*\(/g)) {
    const [, dot, name] = call;
    const own = dot ? -1 : code.split('\n').findIndex((one) => new RegExp(`^\\s*(?:def|class)\\s+${name}\\b`).test(one));
    const table = dot ? OF_A_THING : JOBS;
    const job = own >= 0 ? `does the steps you wrote on line ${own + 1}` : Object.hasOwn(table, name) ? table[name] : '';
    if (!job || found.some((one) => one.name === name)) continue;
    let depth = 0, done = call.index + call[0].length - 1;
    for (; done < bare.length; done++) { if (bare[done] === '(') depth++; else if (bare[done] === ')' && !--depth) break; }
    found.push({ name, job, done });
  }
  return found.sort((a, b) => a.done - b.done).map(({ name, job }) => ({ name, job }));
}
