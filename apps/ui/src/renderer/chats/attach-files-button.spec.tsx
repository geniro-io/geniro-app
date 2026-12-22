// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { AttachFilesButton } from './attach-files-button';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

const openRoot = mountRoots();

function render(
  onFiles: (files: File[]) => void,
  disabled = false,
): HTMLDivElement {
  ({ root, container } = openRoot());
  act(() => {
    root!.render(<AttachFilesButton onFiles={onFiles} disabled={disabled} />);
  });
  return container;
}

describe('AttachFilesButton', () => {
  it('refuses the press while the composer is disabled', () => {
    const host = render(() => {}, true);

    expect(
      host.querySelector<HTMLInputElement>(
        '[data-slot="composer-attach-input"]',
      )!.disabled,
    ).toBe(true);
  });

  it('hands over what was picked and clears the input for the same file again', () => {
    const onFiles = vi.fn();
    const host = render(onFiles);
    const input = host.querySelector<HTMLInputElement>(
      '[data-slot="composer-attach-input"]',
    )!;
    const picked = new File(['x'], 'a.pdf', { type: 'application/pdf' });
    Object.defineProperty(input, 'files', {
      value: [picked],
      configurable: true,
    });

    act(() => {
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });

    expect(onFiles).toHaveBeenCalledWith([picked]);
    expect(input.value).toBe('');
  });
});
