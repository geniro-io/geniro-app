// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { usePresence } from './use-presence';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const EXIT_MS = 150;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function Probe({ open }: { open: boolean }): React.JSX.Element | null {
  const { mounted, leaving } = usePresence(open, EXIT_MS);
  if (!mounted) {
    return null;
  }
  return <span data-mounted={String(mounted)} data-leaving={String(leaving)} />;
}

function mountProbe(open: boolean): HTMLSpanElement {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(<Probe open={open} />);
  });
  return container.querySelector('span')!;
}

function setOpen(open: boolean): void {
  act(() => {
    root!.render(<Probe open={open} />);
  });
}

function advance(ms: number): void {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  container?.remove();
  root = null;
  container = null;
  vi.useRealTimers();
});

describe('usePresence', () => {
  it('stays mounted and leaving for exitMs after open turns false, then unmounts', () => {
    const probe = mountProbe(true);
    expect(probe.dataset.mounted).toBe('true');
    expect(probe.dataset.leaving).toBe('false');

    setOpen(false);
    expect(probe.dataset.mounted).toBe('true');
    expect(probe.dataset.leaving).toBe('true');

    advance(EXIT_MS - 1);
    expect(container!.querySelector('span')).not.toBeNull();

    advance(1);
    expect(container!.querySelector('span')).toBeNull();
  });

  it('cancels the exit when it reopens before the time runs out', () => {
    const probe = mountProbe(true);
    setOpen(false);
    advance(EXIT_MS / 2);
    setOpen(true);

    expect(probe.dataset.mounted).toBe('true');
    expect(probe.dataset.leaving).toBe('false');

    advance(EXIT_MS * 2);
    expect(container!.querySelector('span')).not.toBeNull();
    expect(probe.dataset.leaving).toBe('false');
  });
});
