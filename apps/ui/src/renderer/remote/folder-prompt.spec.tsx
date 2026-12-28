// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createPreloadStub } from '../__fixtures__/preload-stub';
import { askForFolder } from './folder-prompt';
import { FolderPromptDialog } from './folder-prompt-dialog';

let host: HTMLElement;
let root: ReturnType<typeof createRoot>;
const resolveFolder = vi.fn();

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  window.geniro = createPreloadStub({ resolveFolder });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(<FolderPromptDialog />));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  resolveFolder.mockReset();
});

const field = () =>
  document.querySelector<HTMLInputElement>('#folder-prompt-path')!;
const submit = () =>
  act(async () => {
    field().form?.requestSubmit();
  });

describe('choosing a folder on a machine without a window', () => {
  it('answers the folder the machine found, and keeps asking while it finds none', async () => {
    let asked!: Promise<string | null>;
    await act(async () => {
      asked = askForFolder('~/work');
    });
    resolveFolder.mockRejectedValueOnce(
      new Error('There is no folder at /home/me/work.'),
    );
    await submit();
    expect(document.body.textContent).toContain('There is no folder at');

    resolveFolder.mockResolvedValueOnce('/home/me/work');
    await submit();
    await expect(asked).resolves.toBe('/home/me/work');
    expect(field()).toBeNull();
  });

  it('answers nothing when the user cancels', async () => {
    let asked!: Promise<string | null>;
    await act(async () => {
      asked = askForFolder();
    });
    await act(async () =>
      [...document.querySelectorAll('button')]
        .find((button) => button.textContent === 'Cancel')
        ?.click(),
    );
    await expect(asked).resolves.toBeNull();
  });
});
