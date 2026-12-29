// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import type { FooterUpdate } from '../updates/update-status';
import { UpdateControl } from './update-control';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

const openRoot = mountRoots();

function render(
  update: FooterUpdate,
  countWorking?: () => Promise<number>,
): {
  el: HTMLDivElement;
  onInstall: ReturnType<typeof vi.fn>;
  onRelaunch: ReturnType<typeof vi.fn>;
  onShowDetails: ReturnType<typeof vi.fn>;
} {
  const onInstall = vi.fn();
  const onRelaunch = vi.fn();
  const onShowDetails = vi.fn();
  ({ root, container } = openRoot());
  act(() =>
    root!.render(
      <UpdateControl
        update={update}
        countWorking={countWorking}
        onInstall={onInstall}
        onRelaunch={onRelaunch}
        onShowDetails={onShowDetails}
      />,
    ),
  );
  return { el: container, onInstall, onRelaunch, onShowDetails };
}

const press = (el: HTMLElement): void => {
  act(() => el.querySelector('button')!.click());
};

describe('UpdateControl', () => {
  it('offers the version in words and installs only on a press', () => {
    const { el, onInstall, onRelaunch } = render({
      kind: 'install',
      label: 'Update 1.351.0',
      title: 'Update to Geniro 1.351.0',
    });

    expect(el.textContent).toBe('Update 1.351.0');
    expect(onInstall).not.toHaveBeenCalled();
    press(el);
    expect(onInstall).toHaveBeenCalledTimes(1);
    expect(onRelaunch).not.toHaveBeenCalled();
  });

  it('restarts only from its card, which counts the chats the restart cuts off', async () => {
    const countWorking = vi.fn(() => Promise.resolve(2));
    const restart = render(
      {
        kind: 'restart',
        label: 'Restart to update',
        title: 'Ready',
        version: '1.351.0',
      },
      countWorking,
    );
    expect(countWorking).not.toHaveBeenCalled();
    await act(async () => press(restart.el));

    const card = document.querySelector('[data-slot="update-ready"]')!;
    expect(card.textContent).toContain('Geniro 1.351.0 is ready');
    expect(card.textContent).toContain('2 chats are working');
    expect(restart.onRelaunch).not.toHaveBeenCalled();

    const button = (label: string): HTMLButtonElement =>
      [...document.querySelectorAll('button')].find(
        (node) => node.textContent === label,
      )!;
    act(() => button('Later').click());
    expect(document.querySelector('[data-slot="update-ready"]')).toBeNull();
    expect(restart.onRelaunch).not.toHaveBeenCalled();

    await act(async () => press(restart.el));
    act(() => button('Restart now').click());
    expect(restart.onRelaunch).toHaveBeenCalledTimes(1);
  });

  it('marks a failed install with a crimson glyph alone, keeping its words neutral, and opens its details on a press', () => {
    const { el, onInstall, onShowDetails } = render({
      kind: 'error',
      label: 'Update failed · Retry',
      title: 'The checksum did not match',
    });

    const button = el.querySelector('button')!;
    expect(button.className).not.toContain('text-destructive');
    expect(button.querySelector('svg')!.getAttribute('class')).toContain(
      'text-destructive',
    );
    press(el);
    expect(onShowDetails).toHaveBeenCalledTimes(1);
    expect(onInstall).not.toHaveBeenCalled();
  });

  it('reads a version this install cannot apply as text, not a button', () => {
    const { el } = render({
      kind: 'readout',
      label: '1.351.0 available',
      title: 'Update with: brew upgrade --cask geniro',
    });

    expect(el.querySelector('button')).toBeNull();
    expect(el.textContent).toBe('1.351.0 available');
  });
});
