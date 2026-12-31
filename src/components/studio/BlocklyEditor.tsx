import { useEffect, useRef, useState } from 'react';
import * as Blockly from 'blockly';
import { pythonGenerator } from 'blockly/python';
import { javascriptGenerator } from 'blockly/javascript';
import { BOARD_LOOK } from './scratch/boardLook';

interface BlocklyEditorProps {
  xml?: string;
  onChange: (xml: string, code: string) => void;
  language?: string;
}

/** The robot's own orders as blocks. Each one writes the line a learner would type. */
const ROBOT_ORDERS: Array<[string, string, string, number | null]> = [
  ['forward', 'drive forward %1', 'forward', 100], ['backward', 'drive back %1', 'backward', 50], ['right', 'turn right %1', 'turnRight', 90], ['left', 'turn left %1', 'turnLeft', 90],
  ['pendown', 'pen down', 'penDown', null], ['penup', 'pen up', 'penUp', null], ['width', 'line thickness %1', 'setWidth', 8], ['dot', 'draw a dot, size %1', 'dot', 20],
];
let robotReady = false;
function robotBlocks() {
  if (robotReady) return;
  robotReady = true;
  const put = (type: string, json: object, words: (block: Blockly.Block) => string) => { Blockly.Blocks[type] = { init(this: Blockly.Block) { this.jsonInit({ previousStatement: null, nextStatement: null, inputsInline: true, colour: '#0e7490', ...json }); } }; pythonGenerator.forBlock[type] = words; };
  for (const [name, text, order, first] of ROBOT_ORDERS) put(`robot_${name}`, { message0: text, args0: first == null ? [] : [{ type: 'input_value', name: 'N', check: 'Number' }] }, (block) => `robot.${order}(${first == null ? '' : pythonGenerator.valueToCode(block, 'N', 99) || first})\n`);
  put('robot_color', { message0: 'use a %1 pen', args0: [{ type: 'field_dropdown', name: 'C', options: ['red', 'orange', 'green', 'blue', 'purple', 'pink', 'brown', 'black'].map((one) => [one, one]) }] }, (block) => `robot.setColor("${block.getFieldValue('C')}")\n`);
  put('robot_say', { message0: 'say %1', args0: [{ type: 'input_value', name: 'N' }] }, (block) => `robot.say(${pythonGenerator.valueToCode(block, 'N', 99) || '"Hello"'})\n`);
}
const ROBOT_GROUP = {
  kind: 'category', name: 'Robot', colour: '#0e7490',
  contents: [...ROBOT_ORDERS.map(([name, , , first]) => ({ kind: 'block', type: `robot_${name}`, ...(first != null && { inputs: { N: { shadow: { type: 'math_number', fields: { NUM: first } } } } }) })), { kind: 'block', type: 'robot_color' }, { kind: 'block', type: 'robot_say', inputs: { N: { shadow: { type: 'text', fields: { TEXT: 'Hello' } } } } }],
};

export default function BlocklyEditor({ xml, onChange, language = 'python' }: BlocklyEditorProps) {
  const blocklyDiv = useRef<HTMLDivElement>(null);
  const workspaceRef = useRef<Blockly.WorkspaceSvg | null>(null);
  const initialXmlApplied = useRef(false);

  useEffect(() => {
    if (!blocklyDiv.current) return;

    // Toolbox definition
    const toolbox = {
      kind: 'categoryToolbox',
      contents: [
        {
          kind: 'category',
          name: 'Decide',
          colour: '#1f86a8',
          contents: [
            { kind: 'block', type: 'controls_if' },
            { kind: 'block', type: 'logic_compare' },
            { kind: 'block', type: 'logic_operation' },
            { kind: 'block', type: 'logic_negate' },
            { kind: 'block', type: 'logic_boolean' },
          ],
        },
        {
          kind: 'category',
          name: 'Loops',
          colour: '#c96f0c',
          contents: [
            { kind: 'block', type: 'controls_repeat_ext', inputs: { TIMES: { shadow: { type: 'math_number', fields: { NUM: 4 } } } } },
            { kind: 'block', type: 'controls_whileUntil' },
            { kind: 'block', type: 'controls_for', inputs: { FROM: { shadow: { type: 'math_number', fields: { NUM: 1 } } }, TO: { shadow: { type: 'math_number', fields: { NUM: 10 } } }, BY: { shadow: { type: 'math_number', fields: { NUM: 1 } } } } },
            { kind: 'block', type: 'controls_forEach' },
            { kind: 'block', type: 'controls_flow_statements' },
          ],
        },
        {
          kind: 'category',
          name: 'Maths',
          colour: '#2f8a3a',
          contents: [
            { kind: 'block', type: 'math_number' },
            { kind: 'block', type: 'math_arithmetic' },
            { kind: 'block', type: 'math_single' },
            { kind: 'block', type: 'math_trig' },
            { kind: 'block', type: 'math_constant' },
            { kind: 'block', type: 'math_number_property' },
            { kind: 'block', type: 'math_round' },
            { kind: 'block', type: 'math_on_list' },
            { kind: 'block', type: 'math_modulo' },
            { kind: 'block', type: 'math_constrain' },
            { kind: 'block', type: 'math_random_int' },
            { kind: 'block', type: 'math_random_float' },
          ],
        },
        {
          kind: 'category',
          name: 'Words',
          colour: '#8a4fe0',
          contents: [
            { kind: 'block', type: 'text' },
            { kind: 'block', type: 'text_join' },
            { kind: 'block', type: 'text_append' },
            { kind: 'block', type: 'text_length' },
            { kind: 'block', type: 'text_isEmpty' },
            { kind: 'block', type: 'text_indexOf' },
            { kind: 'block', type: 'text_charAt' },
            { kind: 'block', type: 'text_getSubstring' },
            { kind: 'block', type: 'text_changeCase' },
            { kind: 'block', type: 'text_trim' },
            { kind: 'block', type: 'text_print', inputs: { TEXT: { shadow: { type: 'text', fields: { TEXT: 'Hello' } } } } },
            { kind: 'block', type: 'text_prompt_ext', inputs: { TEXT: { shadow: { type: 'text', fields: { TEXT: 'What is your name?' } } } } },
          ],
        },
        {
          kind: 'category',
          name: 'Boxes',
          colour: '#cf5b12',
          custom: 'VARIABLE',
        },
        {
          kind: 'category',
          name: 'Functions',
          colour: '#d6405f',
          custom: 'PROCEDURE',
        },
      ],
    };

    if (language === 'robotics') { robotBlocks(); toolbox.contents.unshift(ROBOT_GROUP as any); }
    const small = window.innerWidth < 640;
    const workspace = Blockly.inject(blocklyDiv.current, {
      toolbox, renderer: 'zelos', media: '/blockly/', theme: BOARD_LOOK,
      grid: { spacing: 28, length: 2, colour: '#cbd5e1', snap: false },
      trashcan: true, sounds: false,
      zoom: { controls: true, wheel: true, pinch: true, startScale: small ? 0.72 : 0.8, maxScale: 1.6, minScale: 0.35, scaleSpeed: 1.15 },
      move: { scrollbars: true, drag: true, wheel: true },
    });

    workspaceRef.current = workspace;

    const onWorkspaceChange = (event: Blockly.Events.Abstract) => {
      // Opening a group or moving the board is not a change to the work.
      if (event.isUiEvent || workspace.isDragging()) return;
      const xmlDom = Blockly.Xml.workspaceToDom(workspace);
      const xmlText = Blockly.Xml.domToText(xmlDom);
      let generatedCode = '';
      
      try {
        if (language === 'python' || language === 'robotics') {
          generatedCode = pythonGenerator.workspaceToCode(workspace);
        } else if (language === 'javascript') {
          generatedCode = javascriptGenerator.workspaceToCode(workspace);
        } else {
          generatedCode = javascriptGenerator.workspaceToCode(workspace);
        }
      } catch (e) {
        console.error('Code generation error:', e);
      }
      
      onChange(xmlText, generatedCode);
    };

    workspace.addChangeListener(onWorkspaceChange);

    // Initial load
    if (xml && !initialXmlApplied.current) {
      try {
        const dom = Blockly.utils.xml.textToDom(xml);
        Blockly.Xml.domToWorkspace(dom, workspace);
        initialXmlApplied.current = true;
      } catch (e) {
        console.error('Failed to load blocks XML', e);
      }
    }

    const watch = new ResizeObserver(() => { if (blocklyDiv.current?.offsetWidth) Blockly.svgResize(workspace); });
    watch.observe(blocklyDiv.current);
    return () => {
      watch.disconnect(); Blockly.hideChaff();
      workspace.dispose();
    };
  }, []); // Only once

  // Update XML if it changes from outside (e.g. project load)
  useEffect(() => {
    if (workspaceRef.current && xml && initialXmlApplied.current) {
      const currentXml = Blockly.Xml.domToText(Blockly.Xml.workspaceToDom(workspaceRef.current));
      if (currentXml !== xml) {
        workspaceRef.current.clear();
        try {
          const dom = Blockly.utils.xml.textToDom(xml);
          Blockly.Xml.domToWorkspace(dom, workspaceRef.current);
        } catch (e) {
          console.error('Failed to update blocks XML', e);
        }
      }
    }
  }, [xml]);

  return (
    <div data-no-drag className="relative h-full w-full bg-white">
       <div ref={blocklyDiv} className="rc-blocks absolute inset-0" />
    </div>
  );
}
