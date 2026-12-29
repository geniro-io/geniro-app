import { describe, expect, it } from 'vitest';

import { aLabelInstruction } from '../__tests__/fixtures';
import { composeLabelInstructions } from './label-instructions-prompt';

describe('composeLabelInstructions', () => {
  it('names the type’s and each label’s section in the order given, marking a project’s own', () => {
    const text = composeLabelInstructions({
      type: 'bug',
      rows: [
        aLabelInstruction({ kind: 'type', label: 'bug', instructions: 'one' }),
        aLabelInstruction({ label: 'auto', instructions: 'two' }),
        aLabelInstruction({
          label: 'phone',
          projectId: 'proj-1',
          instructions: 'three',
        }),
      ],
      epicBrief: 'part of the epic WEB-40',
    });

    const places = [
      '## Type "Bug"\none',
      '## Label "auto"\ntwo',
      '## Label "phone" (project)\nthree',
      'part of the epic WEB-40',
    ].map((part) => text.indexOf(part));
    expect(places).not.toContain(-1);
    expect(places).toEqual([...places].sort((a, b) => a - b));
  });

  it('tells what the type ends with even when nothing else is attached', () => {
    expect(
      composeLabelInstructions({ type: 'bug', rows: [], epicBrief: null }),
    ).toContain('failed before the fix');
  });

  it('sends every text whole, however long', () => {
    const huge = 'x'.repeat(20_000);
    const text = composeLabelInstructions({
      type: 'task',
      rows: [
        aLabelInstruction({ label: 'a', instructions: huge }),
        aLabelInstruction({ label: 'b', instructions: huge }),
      ],
      epicBrief: null,
    });
    expect(text.split(huge)).toHaveLength(3);
  });
});
