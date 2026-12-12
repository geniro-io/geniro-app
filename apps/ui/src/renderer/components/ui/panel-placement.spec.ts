// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import { uncappedRect } from './panel-placement';

describe('uncappedRect', () => {
  it('measures with the cap lifted, putting the cap and the scroll back', () => {
    const panel = document.createElement('div');
    const pane = document.createElement('div');
    panel.append(pane);
    panel.style.maxHeight = '200px';
    Object.defineProperty(pane, 'scrollHeight', { value: 400 });
    Object.defineProperty(pane, 'clientHeight', { value: 200 });
    pane.scrollTop = 120;
    panel.getBoundingClientRect = () => {
      const lifted = panel.style.maxHeight === '';
      // A browser clamps a scroller that no longer overflows.
      if (lifted) {
        pane.scrollTop = 0;
      }
      return { height: lifted ? 400 : 200 } as DOMRect;
    };

    expect(uncappedRect(panel).height).toBe(400);
    expect(panel.style.maxHeight).toBe('200px');
    expect(pane.scrollTop).toBe(120);
  });
});
