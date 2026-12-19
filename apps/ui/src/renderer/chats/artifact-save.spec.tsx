// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

import { isBusyButton, isHeldButton } from '../__tests__/busy-button';
import { mountRoots } from '../__tests__/mount-into-document';
import { ArtifactSaveButton, type ArtifactSaver } from './artifact-save';
import type { PublishedArtifact } from './published-artifact';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;

const openRoot = mountRoots();

const ARTIFACT = {
  artifactId: 'a1',
  title: 'Weekly report',
  version: 1,
} as unknown as PublishedArtifact;

function saverOf(over: Partial<ArtifactSaver>): ArtifactSaver {
  return {
    canSave: true,
    save: vi.fn(),
    savingFrom: null,
    failure: null,
    dismiss: vi.fn(),
    ...over,
  };
}

async function render(saver: ArtifactSaver): Promise<HTMLButtonElement> {
  ({ root } = openRoot());
  await act(async () => {
    root!.render(<ArtifactSaveButton artifact={ARTIFACT} saver={saver} />);
  });
  return document.querySelector<HTMLButtonElement>('button')!;
}

describe('ArtifactSaveButton', () => {
  it('spins, and takes no second press, while the page is being saved', async () => {
    const saver = saverOf({ savingFrom: 'save' });
    const button = await render(saver);

    expect(isBusyButton(button)).toBe(true);
    expect(button.getAttribute('aria-label')).toBe(
      'Save Weekly report as an HTML file',
    );
    await act(async () => button.click());
    expect(saver.save).not.toHaveBeenCalled();
  });

  it('holds, without spinning, while a Try again is saving the same page', async () => {
    const saver = saverOf({ savingFrom: 'retry' });
    const button = await render(saver);

    expect(isHeldButton(button)).toBe(true);
    await act(async () => button.click());
    expect(saver.save).not.toHaveBeenCalled();
  });

  it('saves on a press at rest', async () => {
    const saver = saverOf({});
    const button = await render(saver);

    await act(async () => button.click());

    expect(saver.save).toHaveBeenCalledWith(ARTIFACT);
  });
});
