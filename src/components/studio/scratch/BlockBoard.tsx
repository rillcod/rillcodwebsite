'use client';

import { useEffect, useRef } from 'react';
import * as Blockly from 'blockly';
import { BOARD_LOOK } from './boardLook';
import { BLOCKS, defOf, GROUPS, NUMERIC, type Block, type Script, type Slot, type Value } from '@/lib/lab/scratch/blocks';

type Lists = { names: string[]; messages: string[]; mine: string[]; sprites: string[] };
type Json = Record<string, any>;
/** What the lists inside blocks offer. One board is open at a time. */
const lists: Lists = { names: [], messages: [], mine: [], sprites: [] };
const NEW = '__new__';
const ASK: Record<string, [string, keyof Lists]> = { $names: ['Name of the new number, like score or lives', 'names'], $messages: ['Name of the new message', 'messages'], $mine: ['Name of your new block', 'mine'] };
const uniq = (words: string[]) => [...new Set(words)];
const tidyName = (words: string | null) => (words ?? '').replace(/[[\]()<>\n]/g, '').trim().slice(0, 30);

function choices(slot: Extract<Slot, { kind: 'pick' }>): Array<[string, string]> {
  if (typeof slot.from !== 'string') return slot.from.map((one) => [one, one]);
  const made = (words: string[]): Array<[string, string]> => uniq(words).map((one) => [one, one]);
  if (slot.from === '$places') return made(['random position', 'mouse pointer', ...lists.sprites]);
  if (slot.from === '$touch') return made(['edge', 'mouse pointer', ...lists.sprites]);
  const [, key] = ASK[slot.from];
  return [...made([...lists[key], slot.first]), ['New…', NEW]];
}

/** A list whose choices change as the project grows. */
class PickField extends Blockly.FieldDropdown {
  static fromJson(options: Json) { return new PickField(options.slot); }
  constructor(private slot: Extract<Slot, { kind: 'pick' }>) {
    super(() => choices(slot), (picked: string) => {
      if (picked !== NEW) return undefined;
      const [question, key] = ASK[String(slot.from)], name = tidyName(window.prompt(question));
      if (!name) return null;
      lists[key] = uniq([...lists[key], name]);
      return name;
    });
  }
  getOptions(_useCache?: boolean) { return super.getOptions(false); }
}

let ready = false;
function defineOnce() {
  if (ready) return;
  ready = true;
  Blockly.fieldRegistry.register('rc_pick', PickField as any);
  const pill = (type: string, field: Json) => { Blockly.Blocks[type] = { init(this: Blockly.Block) { this.jsonInit({ message0: '%1', args0: [{ type: 'field_input', name: 'V', ...field }], output: null, colour: '#ffffff' }); } }; };
  pill('rc_num', { text: '0' }); pill('rc_txt', { text: '' });
  for (const one of BLOCKS) {
    const color = GROUPS.find((group) => group.name === one.group)!.color;
    const args = one.slots.map((slot, i) => (slot.kind === 'pick' ? { type: 'rc_pick', name: `A${i}`, slot } : { type: 'input_value', name: `A${i}`, ...(slot.kind === 'b' && { check: 'Boolean' }) }));
    const json: Json = { message0: (one.op === 'ifelse' ? 'if %1 then' : one.text).replace(/%(?!\d)/g, '%%'), args0: args, inputsInline: true, colour: color };
    if (one.shape === 'value') json.output = null; else if (one.shape === 'yesno') json.output = 'Boolean';
    else { if (one.shape !== 'hat') json.previousStatement = null; if (one.shape !== 'last' && !one.ends) json.nextStatement = null; }
    if (one.shape === 'holds') { json.message1 = '%1'; json.args1 = [{ type: 'input_statement', name: 'INSIDE' }]; }
    if (one.op === 'ifelse') { json.message2 = 'else'; json.message3 = '%1'; json.args3 = [{ type: 'input_statement', name: 'OTHERWISE' }]; }
    Blockly.Blocks[`rc_${one.op}`] = { init(this: Blockly.Block) { this.jsonInit(json); if (one.shape === 'hat') (this as any).hat = 'cap'; if (one.op === 'forever') this.setTooltip('The blocks inside go on until you press Stop.'); } };
  }
  Blockly.Blocks.rc_words = { init(this: Blockly.Block) { this.jsonInit({ message0: '%1', args0: [{ type: 'field_input', name: 'V', text: '' }], previousStatement: null, nextStatement: null, colour: '#64748b', tooltip: 'This line is kept, but it does nothing here.' }); } };
}

// ---- The project's blocks to the editor's, and back ----

const pill = (slot: Slot, words: string): Json => ({ type: slot.kind === 'n' && (NUMERIC.test(words) || !words) ? 'rc_num' : 'rc_txt', fields: { V: words } });
function toJson(block: Block): Json {
  if (block.op === 'note' || !Blockly.Blocks[`rc_${block.op}`]) return { type: 'rc_words', fields: { V: String(block.a[0] ?? '') } };
  const fields: Json = {}, inputs: Json = {};
  defOf(block.op).slots.forEach((slot, i) => {
    const value = block.a[i];
    if (slot.kind === 'pick') fields[`A${i}`] = String(value ?? slot.first);
    else if (typeof value === 'object') inputs[`A${i}`] = { ...(slot.kind !== 'b' && { shadow: pill(slot, slot.first) }), block: toJson(value) };
    else if (slot.kind !== 'b') inputs[`A${i}`] = { shadow: pill(slot, value ?? '') };
  });
  if (block.inside?.length) inputs.INSIDE = { block: stackJson(block.inside) };
  if (block.otherwise?.length) inputs.OTHERWISE = { block: stackJson(block.otherwise) };
  return { type: `rc_${block.op}`, fields, inputs };
}
function stackJson(blocks: Block[]): Json {
  const all = blocks.map(toJson);
  for (let i = all.length - 2; i >= 0; i -= 1) all[i].next = { block: all[i + 1] };
  return all[0];
}
function fromBlock(block: Blockly.Block): Block {
  if (block.type === 'rc_words') return { op: 'note', a: [String(block.getFieldValue('V'))], id: block.id };
  const op = block.type.slice(3), one = defOf(op);
  const made: Block = { op, id: block.id, a: one.slots.map((slot, i): Value => {
    if (slot.kind === 'pick') return String(block.getFieldValue(`A${i}`));
    const held = block.getInputTargetBlock(`A${i}`);
    if (!held) return '';
    return held.type === 'rc_num' || held.type === 'rc_txt' ? String(held.getFieldValue('V')) : fromBlock(held);
  }) };
  if (one.shape === 'holds') made.inside = fromStack(block.getInputTargetBlock('INSIDE'));
  if (one.also) made.otherwise = fromStack(block.getInputTargetBlock('OTHERWISE'));
  return made;
}
function fromStack(first: Blockly.Block | null): Block[] { const all: Block[] = []; for (let at = first; at; at = at.getNextBlock()) all.push(fromBlock(at)); return all; }
/** Every stack on the board, from the top down. A value lying by itself is not work yet. */
const scriptsOf = (board: Blockly.WorkspaceSvg): Script[] => board.getTopBlocks(true).filter((block) => !block.outputConnection).map((block) => fromStack(block));

const toolbox = (names: string[]): Json => ({
  kind: 'categoryToolbox',
  contents: GROUPS.map((group) => ({
    kind: 'category', name: group.name, colour: group.color,
    contents: BLOCKS.filter((one) => one.group === group.name && one.op !== 'var').map((one): Json => ({ kind: 'block', ...toJson({ op: one.op, a: one.slots.map((slot) => (slot.kind === 'b' ? '' : slot.first)) }) }))
      .concat(group.name === 'Numbers' ? uniq([...names, 'score']).map((name) => ({ kind: 'block', type: 'rc_var', fields: { A0: name } })) : []),
  })),
});

/** The board where blocks are dragged and joined, for one character. */
export default function BlockBoard({ scripts, using, active, memory, id, onReady, onChange, onPressStack }: {
  scripts: Script[]; using: Lists; active: string[]; memory: Map<string, object>; id: string;
  /** The same blocks, now with their places on the board, so they can glow. */
  onReady: (scripts: Script[]) => void; onChange: (scripts: Script[]) => void; onPressStack: (script: Script) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const board = useRef<Blockly.WorkspaceSvg | null>(null);
  const latest = useRef({ onReady, onChange, onPressStack });
  useEffect(() => { latest.current = { onReady, onChange, onPressStack }; });
  const first = useRef({ scripts, using });
  const lit = useRef<string[]>([]);

  Object.assign(lists, { sprites: using.sprites, names: uniq([...lists.names, ...using.names]), messages: uniq([...lists.messages, ...using.messages]), mine: uniq([...lists.mine, ...using.mine]) });

  useEffect(() => {
    if (!box.current) return;
    defineOnce();
    Object.assign(lists, first.current.using);
    const small = window.innerWidth < 640;
    const space = Blockly.inject(box.current, {
      toolbox: toolbox(lists.names) as Blockly.utils.toolbox.ToolboxDefinition, renderer: 'zelos', media: '/blockly/', trashcan: true, sounds: false,
      theme: BOARD_LOOK,
      grid: { spacing: 28, length: 2, colour: '#cbd5e1', snap: false },
      zoom: { controls: true, wheel: true, pinch: true, startScale: small ? 0.72 : 0.8, maxScale: 1.6, minScale: 0.35, scaleSpeed: 1.15 },
      move: { scrollbars: true, drag: true, wheel: true },
    });
    board.current = space;
    Blockly.Events.disable();
    try {
      const kept = memory.get(id);
      if (kept) Blockly.serialization.workspaces.load(kept, space);
      else {
        for (const script of first.current.scripts) if (script.length) Blockly.serialization.blocks.append(stackJson(script) as Blockly.serialization.blocks.State, space);
        space.cleanUp();
      }
    } catch (error) { console.error('[scratch] blocks did not load', error); } finally { Blockly.Events.enable(); }
    latest.current.onReady(scriptsOf(space));
    // The first look shows the start of the work, not the middle.
    requestAnimationFrame(() => { if (board.current !== space) return; Blockly.svgResize(space); const metrics = space.getMetrics(); space.scroll(24 - metrics.contentLeft + metrics.viewLeft + space.scrollX, 24 - metrics.contentTop + metrics.viewTop + space.scrollY); });

    let timer: ReturnType<typeof setTimeout> | undefined, known = lists.names.join();
    const say = () => { clearTimeout(timer); timer = undefined; latest.current.onChange(scriptsOf(space)); if (known !== lists.names.join()) { known = lists.names.join(); space.updateToolbox(toolbox(lists.names) as Blockly.utils.toolbox.ToolboxDefinition); } };
    const hear = (event: Blockly.Events.Abstract) => {
      if (event.type === Blockly.Events.CLICK) {
        const pressed = event as Blockly.Events.Click;
        const block = pressed.targetType === 'block' && pressed.blockId ? space.getBlockById(pressed.blockId) : null;
        const root = block?.getRootBlock();
        if (root && !root.outputConnection) latest.current.onPressStack(fromStack(root));
        return;
      }
      if (event.isUiEvent || space.isDragging()) return;
      clearTimeout(timer); timer = setTimeout(say, 120);
    };
    space.addChangeListener(hear);
    const watch = new ResizeObserver(() => { if (box.current?.offsetWidth) Blockly.svgResize(space); });
    watch.observe(box.current);
    return () => {
      // The last move is never lost, even when the board closes at once.
      if (timer) say();
      memory.set(id, Blockly.serialization.workspaces.save(space));
      watch.disconnect(); Blockly.hideChaff(); space.dispose(); board.current = null;
    };
  }, [id, memory]);

  // The blocks being done now glow.
  useEffect(() => {
    const space = board.current;
    if (!space) return;
    for (const one of lit.current) if (!active.includes(one)) (space.getBlockById(one) as Blockly.BlockSvg | null)?.setHighlighted(false);
    for (const one of active) if (!lit.current.includes(one)) (space.getBlockById(one) as Blockly.BlockSvg | null)?.setHighlighted(true);
    lit.current = active;
  }, [active]);

  return <div ref={box} data-no-drag className="rc-blocks absolute inset-0" />;
}
