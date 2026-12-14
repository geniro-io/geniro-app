// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { UpdateEnvironment, UpdateFailure } from '../../shared/contracts';
import { updateFailureDetails } from '../../shared/update-failure';
import { UpdateFailureRow } from './update-failure-row';

const clipboard = vi.hoisted(() => ({
  writeClipboard: vi.fn<(text: string) => Promise<void>>(),
}));
vi.mock('../clipboard', () => clipboard);

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const FAILURE: UpdateFailure = {
  step: 'download',
  reason: 'offline',
  error: 'fetch failed: getaddrinfo ENOTFOUND objects.githubusercontent.com',
  code: 'ENOTFOUND',
  path: null,
  at: '2026-12-04T10:15:00.000Z',
  fromVersion: '1.4.0',
  toVersion: '1.5.0',
  neededBytes: null,
  freeBytes: null,
};

const ENVIRONMENT: UpdateEnvironment = {
  os: 'macOS 15.0',
  arch: 'arm64',
  installPath: '/Applications/Geniro.app',
  logPath: '/Users/test/Library/Logs/Geniro/update.log',
};

let root: Root | null = null;
let container: HTMLDivElement | null = null;

beforeEach(() => {
  clipboard.writeClipboard.mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
});

function render(
  options: { busy?: boolean; remote?: boolean; failure?: UpdateFailure } = {},
): {
  el: HTMLDivElement;
  onRetry: ReturnType<typeof vi.fn>;
  onOpenLog: ReturnType<typeof vi.fn>;
} {
  const onRetry = vi.fn();
  const onOpenLog = vi.fn();
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  act(() =>
    root!.render(
      <UpdateFailureRow
        failure={FAILURE}
        environment={ENVIRONMENT}
        onRetry={onRetry}
        onOpenLog={onOpenLog}
        {...options}
      />,
    ),
  );
  return { el: container, onRetry, onOpenLog };
}

function button(el: HTMLElement, name: string): HTMLButtonElement | null {
  return (
    [...el.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === name,
    ) ?? null
  );
}

describe('UpdateFailureRow', () => {
  it('says what failed, what to do about it, and the error with its code', () => {
    const { el } = render();

    expect(
      el.querySelector('[data-slot="update-failure-headline"]')?.textContent,
    ).toBe('Downloading Geniro 1.5.0 failed: Geniro could not reach GitHub.');
    expect(
      el.querySelector('[data-slot="update-failure-advice"]')?.textContent,
    ).toBe('Check your internet connection, proxy or VPN, then press Retry.');
    expect(
      el.querySelector('[data-slot="update-failure-error"]')?.textContent,
    ).toBe('fetch failed: getaddrinfo ENOTFOUND objects.githubusercontent.com');
  });

  it('adds a code the error does not name', () => {
    const { el } = render({
      failure: { ...FAILURE, error: 'socket hang up', code: 'ECONNRESET' },
    });

    expect(
      el.querySelector('[data-slot="update-failure-error"]')?.textContent,
    ).toBe('socket hang up (ECONNRESET)');
  });

  it('does not repeat a code the error already names', () => {
    const { el } = render({
      failure: {
        ...FAILURE,
        error: 'release feed returned HTTP 403 (x-ratelimit-remaining 0)',
        code: 'HTTP 403',
      },
    });

    expect(
      el.querySelector('[data-slot="update-failure-error"]')?.textContent,
    ).toBe('release feed returned HTTP 403 (x-ratelimit-remaining 0)');
  });

  it('retries on a press', () => {
    const { el, onRetry } = render();

    act(() => button(el, 'Retry')!.click());

    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('will not retry while an update is already running', () => {
    const { el, onRetry } = render({ busy: true });

    expect(button(el, 'Retry')!.disabled).toBe(true);
    act(() => button(el, 'Retry')!.click());
    expect(onRetry).not.toHaveBeenCalled();
  });

  it('opens the update log on a press', () => {
    const { el, onOpenLog } = render();

    act(() => button(el, 'Open update log')!.click());

    expect(onOpenLog).toHaveBeenCalledTimes(1);
  });

  it('opens the release page of the version in the browser for a manual download', () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const { el } = render();

    act(() => button(el, 'Download manually')!.click());

    expect(open).toHaveBeenCalledWith(
      'https://github.com/geniro-io/geniro-app/releases/tag/v1.5.0',
      '_blank',
      'noopener',
    );
    open.mockRestore();
  });

  it('copies exactly the details block for this failure', async () => {
    const { el } = render();

    await act(async () => {
      button(el, 'Copy details')!.click();
    });

    expect(clipboard.writeClipboard).toHaveBeenCalledWith(
      updateFailureDetails(FAILURE, ENVIRONMENT),
    );
  });

  it('leaves a paired phone the words and the copy, with no action on the Mac', () => {
    const { el } = render({ remote: true });

    expect(button(el, 'Retry')).toBeNull();
    expect(button(el, 'Open update log')).toBeNull();
    expect(button(el, 'Download manually')).not.toBeNull();
    expect(button(el, 'Copy details')).not.toBeNull();
  });
});
