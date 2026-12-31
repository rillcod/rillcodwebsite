import { defOf, lineOf, type Block, type Value } from './blocks';

/** What the program knew just before a block, so the block can be explained with real values. */
export type Know = { value: (value: Value | undefined) => string | number | boolean; yes: (value: Value | undefined) => boolean; vars: Map<string, string | number>; x: number; y: number; dir: number; costume: number; pen: boolean };

const round = (value: unknown) => { const n = Number(value); return Number.isFinite(n) && String(value).trim() !== '' ? String(Math.round(n * 10) / 10) : String(value); };
const chance = (value: Value | undefined): boolean => typeof value === 'object' && (value.op === 'random' || value.a.some(chance));
const way = (dir: number) => (dir === 90 ? 'to the right' : dir === -90 ? 'to the left' : dir === 0 ? 'up' : Math.abs(dir) === 180 ? 'down' : `the way it points (${round(dir)})`);
const NEARLY: Record<string, string> = { more: 'bigger than', less: 'smaller than', equals: 'the same as' };

/** "Is score (3) bigger than 5?" */
function asks(test: Value | undefined, know: Know): string {
  if (typeof test !== 'object') return 'There is no question in it yet.';
  const name = (value: Value | undefined) => { if (typeof value !== 'object') return String(value ?? ''); return chance(value) ? 'a number picked by chance' : `${lineOf(value)} (${round(know.value(value))})`; };
  if (NEARLY[test.op]) return `Is ${name(test.a[0])} ${NEARLY[test.op]} ${name(test.a[1])}?`;
  if (test.op === 'touching') return `Is it touching ${test.a[0]}?`;
  if (test.op === 'keydown') return `Is the ${test.a[0]} key held down?`;
  if (test.op === 'mousedown') return 'Is the mouse, or a finger, pressing?';
  return `Is this true: ${lineOf(test)}?`;
}

/** What a block is about to do, and why, in one or two short sentences. */
export function whyBlock(block: Block, know: Know): string {
  const { op, a } = block;
  // A number picked by chance is not known until it is picked.
  const say = (i: number) => (chance(a[i]) ? 'a number picked by chance' : round(know.value(a[i])));
  const num = (i: number) => (chance(a[i]) ? NaN : Number(know.value(a[i])) || 0);
  const signed = (i: number, up: string, down: string) => (Number.isNaN(num(i)) ? `${up} or ${down} by ${say(i)}` : num(i) < 0 ? `${down} ${round(-num(i))}` : `${up} ${say(i)}`);
  const from = (axis: 'x' | 'y') => { const by = num(0); return Number.isNaN(by) ? '' : ` ${axis} was ${round(know[axis])}, now it is ${round(know[axis] + by)}.`; };
  switch (op) {
    case 'move': return `Walks ${say(0)} steps ${way(know.dir)}${know.pen ? ', drawing a line' : ''}.`;
    case 'right': return `Turns ${say(0)} degrees to the right. Its next move goes that way.`;
    case 'left': return `Turns ${say(0)} degrees to the left. Its next move goes that way.`;
    case 'goto': return `Jumps at once to x ${say(0)}, y ${say(1)}. The middle of the stage is 0, 0.`;
    case 'goplace': return `Jumps at once to ${a[0]}.`;
    case 'glide': return `Slides to x ${say(1)}, y ${say(2)}, taking ${say(0)} seconds.`;
    case 'glideplace': return `Slides to ${a[1]}, taking ${say(0)} seconds.`;
    case 'point': return `Faces ${Number.isNaN(num(0)) ? 'a new way' : way(num(0))}.`;
    case 'towards': return `Turns to face ${a[0]}.`;
    case 'changex': return `Goes ${signed(0, 'right', 'left')}.${from('x')}`;
    case 'changey': return `Goes ${signed(0, 'up', 'down')}.${from('y')}`;
    case 'setx': return `Goes to x ${say(0)}. Its height stays the same.`;
    case 'sety': return `Goes to y ${say(0)}. It stays in the same line up and down.`;
    case 'bounce': return 'If it has reached the edge, it turns back.';
    case 'rotation': return a[0] === 'left-right' ? 'From now it only looks left or right, and never turns upside down.' : a[0] === 'all around' ? 'From now it can turn all the way round.' : 'From now its picture never turns.';
    case 'say': case 'think': return `Shows “${say(0)}” until something else is said.`;
    case 'sayfor': case 'thinkfor': return `Shows “${say(0)}” for ${say(1)} seconds, then goes on.`;
    case 'next': return 'Changes to its next picture. Doing this again and again makes it look alive.';
    case 'costume': return `Changes to picture number ${say(0)}.`;
    case 'backdrop': return `Changes the place to ${a[0]}.`;
    case 'changesize': return `Gets ${signed(0, 'bigger by', 'smaller by')}.`;
    case 'setsize': return `Becomes ${say(0)}% of its real size.`;
    case 'changeeffect': case 'seteffect': return a[0] === 'ghost' ? 'Changes how clearly you can see through it.' : 'Changes its colour.';
    case 'cleareffects': return 'Takes away the colour and see-through changes.';
    case 'show': return 'Can be seen again.';
    case 'hide': return 'Cannot be seen, but its blocks go on.';
    case 'front': return 'Stands in front of the others.';
    case 'play': return `Starts the ${a[0]} sound and goes on at once.`;
    case 'playuntil': return `Plays the ${a[0]} sound and waits for it to end.`;
    case 'tone': return `Plays note ${say(0)}. A bigger number is a higher note.`;
    case 'tempo': return `Sets how fast the notes go: ${say(0)}.`;
    case 'quiet': return 'Stops every sound.';
    case 'send': return `Tells everyone “${a[0]}”. Every “when I receive ${a[0]}” starts now.`;
    case 'sendwait': return `Tells everyone “${a[0]}” and waits until they finish.`;
    case 'wait': return `Waits ${say(0)} seconds before the next block.`;
    case 'waituntil': return `${asks(a[0], know)} ${know.yes(a[0]) ? 'Yes, so it goes on.' : 'Not yet, so it waits here.'}`;
    case 'repeat': return `Does the blocks inside ${say(0)} times, then goes on.`;
    case 'forever': return 'Does the blocks inside again and again until you press Stop.';
    case 'until': return `${asks(a[0], know)} ${know.yes(a[0]) ? 'Yes, so it is finished here.' : 'No, so it does the blocks inside, then asks again.'}`;
    case 'if': return `${asks(a[0], know)} ${typeof a[0] !== 'object' || chance(a[0]) ? '' : know.yes(a[0]) ? 'Yes, so it does the blocks inside.' : 'No, so it leaves the blocks inside.'}`.trim();
    case 'ifelse': return `${asks(a[0], know)} ${typeof a[0] !== 'object' || chance(a[0]) ? '' : know.yes(a[0]) ? 'Yes, so it does the first part.' : 'No, so it does the part under else.'}`.trim();
    case 'stopothers': return 'Stops its other stacks. This one goes on.';
    case 'stop': return a[0] === 'all' ? 'Stops everything.' : 'Ends this stack here.';
    case 'clone': return 'Makes a copy of itself. The copy begins at “when I start as a clone”.';
    case 'unclone': return 'This copy goes away.';
    case 'ask': return `Asks “${say(0)}” and waits. What you type is kept in “answer”.`;
    case 'resettimer': return 'The timer starts again from 0.';
    case 'set': return `Puts ${say(1)} in ${a[0]}. What was there before is gone.`;
    case 'change': { const was = Number(know.vars.get(String(a[0])) ?? 0) || 0, by = num(1); return Number.isNaN(by) ? `Adds ${say(1)} to ${a[0]}.` : `${a[0]} was ${round(was)}. ${by < 0 ? `It loses ${round(-by)}` : `It gets ${round(by)} more`}, so now it is ${round(was + by)}.`; }
    case 'erase': return 'Cleans every line off the stage.';
    case 'pendown': return 'Puts the pen down. From now it draws when it moves.';
    case 'penup': return 'Lifts the pen. From now it moves without drawing.';
    case 'pencolor': return `The next lines will be ${a[0]}.`;
    case 'pennext': return 'Changes the colour of the next lines a little.';
    case 'pensize': return `The next lines will be ${say(0)} thick.`;
    case 'stamp': return 'Prints a picture of itself on the stage.';
    case 'do': return `Goes to the blocks under “define ${a[0]}”, does them, then comes back.`;
    default: return defOf(op).op === 'note' ? 'This line is only a note, so nothing happens.' : 'Does this block.';
  }
}
