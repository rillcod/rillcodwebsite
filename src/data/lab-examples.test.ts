import { describe, expect, it } from 'vitest';
import { PLAY_LANGUAGES } from '@/lib/lab/work';
import { anyBlock, readProject, writeProject } from '@/lib/lab/scratch/blocks';
import { runFor } from '@/lib/lab/scratch/run';
import { ideaOf, LAB_EXAMPLES } from './lab-examples';

const all = Object.entries(LAB_EXAMPLES).flatMap(([language, ideas]) => ideas.map((idea) => ({ language, idea })));

describe('things to make', () => {
  it('has plenty for everything, easy ones first', () => {
    for (const { id } of PLAY_LANGUAGES) {
      expect(LAB_EXAMPLES[id].length, id).toBeGreaterThanOrEqual(6);
      const levels = LAB_EXAMPLES[id].map((one) => one.level);
      expect(levels, id).toEqual([...levels].sort());
      expect(new Set(LAB_EXAMPLES[id].map((one) => one.name)).size).toBe(levels.length);
    }
    expect(ideaOf('scratch', 'Catch the mango')?.steps.length).toBeGreaterThan(2);
    expect(ideaOf('python', 'My own work')).toBeNull();
  });
  it('no step is ticked before the learner does it, and what "Show me" shows is right', () => {
    for (const { language, idea } of all) for (const step of idea.steps) {
      const where = `${language} / ${idea.name} / ${step.say}`;
      expect(step.done.global, where).toBe(false);
      expect(step.done.test(idea.code), `${where} is ticked already`).toBe(false);
      expect(step.say.length, where).toBeLessThan(150);
      expect(step.show.length, where).toBeGreaterThan(5);
    }
  });
  it('Scratch ideas are written as the board writes them, know every block, and move', () => {
    for (const idea of LAB_EXAMPLES.scratch) {
      const project = readProject(idea.code);
      expect(writeProject(project).trimEnd(), idea.name).toBe(idea.code.trimEnd());
      expect(anyBlock(project, (block) => block.op === 'note'), idea.name).toBe(false);
      expect(() => runFor(project, 3), idea.name).not.toThrow();
      for (const step of idea.steps) {
        const shown = readProject(`when green flag clicked\nset [score] to (0)\n${step.show.replace(/^when .*\n/, '')}`);
        expect(anyBlock(shown, (block) => block.op === 'note'), `${idea.name}: ${step.show}`).toBe(false);
      }
    }
  });
});
