// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  type CardLayout,
  CardLayoutProvider,
} from '../components/transcript-card';
import { useHazardGate } from './text-hazard-gate';
import { VerdictFooter } from './verdict-footer';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  container?.remove();
  root = null;
  container = null;
});

function Footer({
  onRespond,
}: {
  onRespond: (allow: boolean) => void;
}): React.JSX.Element {
  const gate = useHazardGate('ls -la');
  return (
    <VerdictFooter
      verdict={null}
      expired={false}
      sending={false}
      gate={gate}
      respond={onRespond}
      optionButtons={<button type="button">Allow for this run</button>}
      verdictLine={null}
    />
  );
}

function draw(layout: CardLayout): HTMLElement {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(
      <CardLayoutProvider value={layout}>
        <Footer onRespond={vi.fn()} />
      </CardLayoutProvider>,
    );
  });
  return container;
}

describe('VerdictFooter in the gallery layout', () => {
  it('draws Approve and the option from the left of the footer bar, and Deny last, pushed to its far end', () => {
    const el = draw('gallery');
    const footer = el.querySelector<HTMLElement>(
      '[data-slot="transcript-card-footer"]',
    )!;
    expect(footer.dataset.layout).toBe('gallery');
    const buttons = [...footer.querySelectorAll('button')];
    expect(buttons.map((b) => b.textContent)).toEqual([
      'Approve',
      'Allow for this run',
      'Deny',
    ]);
    expect(buttons[2]!.className).toContain('ml-auto');
    expect(buttons[2]!.parentElement!.className).not.toContain(
      'justify-center',
    );
  });
});

describe('VerdictFooter in the manager chat', () => {
  it('keeps Deny pushed to the far end of its row', () => {
    const el = draw('chat');
    const deny = [...el.querySelectorAll('button')].find(
      (b) => b.textContent === 'Deny',
    )!;
    expect(deny.className).toContain('ml-auto');
    expect(deny.parentElement!.className).not.toContain('justify-center');
  });
});
