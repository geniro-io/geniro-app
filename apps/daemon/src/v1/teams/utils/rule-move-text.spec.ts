import { describe, expect, it } from 'vitest';

import { ruleTextHeld } from './rule-move-text';

const BLOCKS = [
  { text: 'Use pnpm.' },
  { text: 'Before a push, run   the acme checks\nand attach their log.' },
];

describe('ruleTextHeld', () => {
  it("finds a project item's exact text in the blocks, spacing aside", () => {
    expect(
      ruleTextHeld(
        {
          target: 'project',
          change: 'run the acme checks and attach their log.',
        },
        { blocks: BLOCKS },
      ),
    ).toBe(true);
  });

  it('misses a project item whose text the blocks only paraphrase, and an empty one', () => {
    expect(
      ruleTextHeld(
        { target: 'project', change: 'Run the acme checks before pushing.' },
        { blocks: BLOCKS },
      ),
    ).toBe(false);
    expect(
      ruleTextHeld({ target: 'project', change: '  ' }, { blocks: BLOCKS }),
    ).toBe(false);
  });

  it("compares an overlay item's YAML values with the overlay's, never the fragment whole", () => {
    const overlay = {
      members: {
        reviewer: {
          settings: { effort: 'low' },
          instructions: 'Review the acme module first.\nThen the rest.',
        },
      },
    };
    expect(
      ruleTextHeld(
        {
          target: 'overlay',
          change:
            'members:\n  reviewer:\n    instructions: Review the acme module first.',
        },
        { overlay },
      ),
    ).toBe(true);
    expect(
      ruleTextHeld(
        { target: 'overlay', change: 'reviewer:\n  settings: { effort: low }' },
        { overlay },
      ),
    ).toBe(true);
  });

  it('holds a single word to an equal value, so a word inside a longer one is no match', () => {
    const overlay = { members: { reviewer: { instructions: 'Follow it.' } } };
    expect(
      ruleTextHeld({ target: 'overlay', change: 'effort: low' }, { overlay }),
    ).toBe(false);
  });

  it('misses an overlay item when one of its values is absent, or the overlay is gone', () => {
    const overlay = { members: { reviewer: { settings: { effort: 'low' } } } };
    expect(
      ruleTextHeld(
        { target: 'overlay', change: 'effort: low\nmodel: sonnet' },
        { overlay },
      ),
    ).toBe(false);
    expect(
      ruleTextHeld(
        { target: 'overlay', change: 'effort: low' },
        { overlay: undefined },
      ),
    ).toBe(false);
  });
});
