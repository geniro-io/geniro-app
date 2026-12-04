// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { FooterUpdate } from '../updates/update-status';
import { UpdateControl } from './update-control';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
});

function render(update: FooterUpdate): {
  el: HTMLDivElement;
  onInstall: ReturnType<typeof vi.fn>;
  onRelaunch: ReturnType<typeof vi.fn>;
  onShowDetails: ReturnType<typeof vi.fn>;
} {
  const onInstall = vi.fn();
  const onRelaunch = vi.fn();
  const onShowDetails = vi.fn();
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  act(() =>
    root!.render(
      <UpdateControl
        update={update}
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

  it('draws a small bar beside the percentage once the download has a fraction', () => {
    const { el } = render({
      kind: 'progress',
      label: 'Updating 62%',
      title: 'Downloading',
      fraction: 0.62,
    });

    const bar = el.querySelector('[role="progressbar"]');
    expect(bar?.getAttribute('aria-valuenow')).toBe('62');
    expect(el.querySelector('button')!.disabled).toBe(true);
  });

  it('draws no percentage before the first chunk has landed', () => {
    const { el } = render({
      kind: 'progress',
      label: 'Updating',
      title: 'Downloading',
      fraction: null,
    });

    expect(el.textContent).not.toMatch(/%/);
    expect(
      el.querySelector('[role="progressbar"]')?.hasAttribute('aria-valuenow'),
    ).toBe(false);
  });

  it('fills only the restart, which relaunches on a press', () => {
    const restart = render({
      kind: 'restart',
      label: 'Restart to update',
      title: 'Ready',
    });
    expect(restart.el.querySelector('button')!.className).toContain(
      'bg-primary',
    );
    press(restart.el);
    expect(restart.onRelaunch).toHaveBeenCalledTimes(1);
    expect(restart.onInstall).not.toHaveBeenCalled();
    act(() => root?.unmount());
    container?.remove();

    const offer = render({
      kind: 'install',
      label: 'Update 1.351.0',
      title: 'Update',
    });
    expect(offer.el.querySelector('button')!.className).not.toContain(
      'bg-primary',
    );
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
