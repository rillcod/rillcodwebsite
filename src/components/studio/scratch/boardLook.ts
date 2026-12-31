import * as Blockly from 'blockly';

/** One look for every board of blocks: white, with the colours of the groups doing the work. */
export const BOARD_LOOK = Blockly.Theme.defineTheme('rillcod-board', {
  name: 'rillcod-board', base: Blockly.Themes.Zelos, startHats: true, fontStyle: { family: 'system-ui, sans-serif', weight: '600', size: 12 },
  componentStyles: { workspaceBackgroundColour: '#ffffff', toolboxBackgroundColour: '#ffffff', toolboxForegroundColour: '#0f172a', flyoutBackgroundColour: '#f1f5f9', flyoutForegroundColour: '#0f172a', flyoutOpacity: 0.98, scrollbarColour: '#94a3b8', scrollbarOpacity: 0.5 },
} as any);
