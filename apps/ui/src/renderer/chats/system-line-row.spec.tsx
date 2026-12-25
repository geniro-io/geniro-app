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

  it('leaves the time out when none is given', () => {
    render();
    expect(container.querySelector('time')).toBeNull();
  });
});
