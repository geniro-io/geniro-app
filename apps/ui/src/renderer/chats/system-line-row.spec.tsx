// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { SystemLineRow } from './system-line-row';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

describe('SystemLineRow', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  function render(props: Partial<Parameters<typeof SystemLineRow>[0]> = {}) {
    act(() => {
      root.render(
        <SystemLineRow
          caption="MCP servers still starting"
          message="their tools are missing from this turn: claude.ai Linear."
          {...props}
        />,
      );
    });
  }

  it('draws the caption in ink, then the sentence, with the clock time, on one quiet row', () => {
    render({ time: '14:02' });
    const row = container.querySelector('[data-slot="system-line"]');
    expect(row?.querySelector('b')?.textContent).toBe(
      'MCP servers still starting',
    );
    expect(row?.textContent).toContain(
      'MCP servers still starting — their tools are missing from this turn: claude.ai Linear.',
    );
    expect(row?.querySelector('time')?.textContent).toBe('14:02');
  });

  it('leads with an icon and is never a centred note block', () => {
    render();
    const row = container.querySelector('[data-slot="system-line"]');
    expect(row?.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    expect(container.querySelector('[data-role="note"]')).toBeNull();
  });

  it('wraps a long sentence instead of cutting the server names', () => {
    render();
    expect(
      container.querySelector('[data-slot="system-line"] .whitespace-normal'),
    ).not.toBeNull();
  });

  it('leaves the time out when none is given', () => {
    render();
    expect(container.querySelector('time')).toBeNull();
  });
});
