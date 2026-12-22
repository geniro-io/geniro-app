// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { type MarkState, StateMark } from './state-mark';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

const openRoot = mountRoots();

function render(state: MarkState, glyphOnly = false): HTMLElement {
  ({ root, container } = openRoot());
  act(() => {
    root!.render(<StateMark state={state} glyphOnly={glyphOnly} />);
  });
  return container.querySelector<HTMLElement>('[data-slot="state-mark"]')!;
}

describe('StateMark', () => {
  it('never animates a state other than working', () => {
    for (const state of [
      'needs-you',
      'completed',
      'failed',
      'stopped',
    ] as const) {
      const mark = render(state);
      expect(mark.querySelector('svg')?.getAttribute('class')).not.toContain(
        'animate-spin',
      );
      expect(mark.querySelector('[data-slot="spinner"]')).toBeNull();
      act(() => root?.unmount());
      container?.remove();
    }
  });
});
