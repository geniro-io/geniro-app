// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { WorkingRow } from './live-row';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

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

describe('WorkingRow waiting for agents', () => {
  it('says the lead waits for agents, with the pause glyph and no spinner', () => {
    act(() =>
      root.render(<WorkingRow since={Date.now() - 8_000} waitingForAgents />),
    );

    expect(container.textContent).toContain('Waiting for agents');
    expect(container.querySelector('[data-slot="spinner"]')).toBeNull();
    expect(container.querySelector('svg.lucide-pause')).not.toBeNull();
  });
});

describe('WorkingRow held on background work', () => {
  it('names the background tasks the turn waits on, with a pause glyph and no spinner', () => {
    act(() => root.render(<WorkingRow since={Date.now() - 8_000} held={2} />));

    expect(container.textContent).toContain('Waiting on 2 background tasks');
    expect(container.querySelector('[data-slot="spinner"]')).toBeNull();
    expect(container.querySelector('svg.lucide-pause')).not.toBeNull();
  });

  it('draws the pause glyph, not a spinner, while it waits on an awaited call', () => {
    act(() =>
      root.render(
        <WorkingRow
          waiting={{ callee: 'Tony Stark', callId: 'call-3', more: 0 }}
        />,
      ),
    );

    expect(container.textContent).toContain(
      'Waiting for agents: Tony Stark · call-3',
    );
    expect(container.querySelector('[data-slot="spinner"]')).toBeNull();
    expect(container.querySelector('svg.lucide-pause')).not.toBeNull();
  });

  it('keeps the spinner and names no wait when nothing is held', () => {
    act(() => root.render(<WorkingRow since={Date.now() - 8_000} />));

    expect(container.textContent).not.toContain('Waiting ');
    expect(container.querySelector('[data-slot="spinner"]')).not.toBeNull();
    expect(container.querySelector('svg.lucide-pause')).toBeNull();
  });
});
