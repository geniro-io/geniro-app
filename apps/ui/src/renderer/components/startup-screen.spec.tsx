// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { writeClipboardMock } = vi.hoisted(() => ({
  writeClipboardMock: vi.fn(),
}));

vi.mock('../clipboard', () => ({ writeClipboard: writeClipboardMock }));

import { mountRoots } from '../__tests__/mount-into-document';
import { pinWholeSecond } from '../__tests__/whole-second';
import { StartupScreen } from './startup-screen';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

beforeEach(pinWholeSecond);

afterEach(() => {
  vi.useRealTimers();
});

const openRoot = mountRoots();

function render(props: React.ComponentProps<typeof StartupScreen>): string {
  ({ root, container } = openRoot());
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
