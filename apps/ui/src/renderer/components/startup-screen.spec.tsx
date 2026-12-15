// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { writeClipboardMock } = vi.hoisted(() => ({
  writeClipboardMock: vi.fn(),
}));

vi.mock('../clipboard', () => ({ writeClipboard: writeClipboardMock }));

import { pinWholeSecond } from '../__tests__/whole-second';
import { StartupScreen } from './startup-screen';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

beforeEach(pinWholeSecond);

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
  vi.useRealTimers();
});

function render(props: React.ComponentProps<typeof StartupScreen>): string {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  act(() => root?.render(<StartupScreen {...props} />));
  return container.textContent ?? '';
}

describe('StartupScreen', () => {
  it('says the data is being updated, with the step, while the engine migrates', () => {
    const text = render({
      since: Date.now(),
      migrating: { id: '0002-rename', step: 1, of: 2 },
    });

    expect(text).toContain('Updating your data…');
    expect(text).toContain('Step 1 of 2');
    expect(text).not.toContain('Starting Geniro');
  });

  it('names no step count for a migration of one step', () => {
    const text = render({
      since: Date.now(),
      migrating: { id: '0002-rename', step: 1, of: 1 },
    });

    expect(text).toContain('Updating your data…');
    expect(text).toContain('Bringing your data up to this version');
    expect(text).not.toContain('Step 1 of 1');
  });

  it('says it is starting on an ordinary start', () => {
    const text = render({ since: Date.now() });

    expect(text).toContain('Starting Geniro');
    expect(text).not.toContain('Updating your data');
  });

  it('fills its line by step of the total while the migration has more than one step', () => {
    render({
      since: Date.now(),
      migrating: { id: '0002-rename', step: 2, of: 5 },
    });

    expect(
      container
        ?.querySelector('[role="progressbar"]')
        ?.getAttribute('aria-valuenow'),
    ).toBe('40');
  });

  it('keeps the explanation in the layout from the first frame, hidden until the wait runs long', () => {
    const explanationOf = (): HTMLElement | null =>
      [...(container?.querySelectorAll<HTMLElement>('p') ?? [])].find((node) =>
        node.textContent?.startsWith('Still working.'),
      ) ?? null;

    const fresh = render({ since: Date.now() });
    expect(fresh).not.toContain(' · ');
    expect(explanationOf()?.getAttribute('aria-hidden')).toBe('true');
    expect(explanationOf()?.className).toContain('opacity-0');
    expect(explanationOf()?.className).toContain('min-h-[2lh]');
    act(() => root?.unmount());
    container?.remove();

    const slow = render({ since: Date.now() - 13_000 });
    expect(slow).toMatch(/Opening your chats and teams · 1[34]s/);
    expect(explanationOf()?.getAttribute('aria-hidden')).toBe('false');
    expect(explanationOf()?.className).toContain('opacity-100');
  });

  it('shows the reason in its box beside Retry, and Copy details copies that reason', async () => {
    render({
      since: Date.now(),
      reason: 'daemon exited during startup (code 1)',
      onRetry: () => undefined,
    });

    expect(
      container?.querySelector('[data-slot="error-details"]')?.textContent,
    ).toBe('daemon exited during startup (code 1)');
    const buttons = [...(container?.querySelectorAll('button') ?? [])];
    const retry = buttons.find((node) => node.textContent === 'Retry');
    const copy = buttons.find((node) => node.textContent === 'Copy details');
    expect(copy?.parentElement).toBe(retry?.parentElement);
    await act(async () => {
      copy?.click();
    });
    expect(writeClipboardMock).toHaveBeenCalledWith(
      'daemon exited during startup (code 1)',
    );
  });

  it('shows the failure, not the migration, once the start failed', () => {
    const text = render({
      since: Date.now(),
      migrating: { id: '0002-rename', step: 1, of: 1 },
      reason: 'updating your data failed at 0002-rename',
    });

    expect(text).toContain('The local engine didn’t start');
    expect(text).not.toContain('Updating your data…');
  });
});
