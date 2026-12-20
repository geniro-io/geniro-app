// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

import {
  isBusyButton,
  isHeldButton,
  unsettled,
} from '../__tests__/busy-button';
import { mountRoots } from '../__tests__/mount-into-document';
import type * as remoteSessionModule from '../remote/remote-session';
import type * as artifactExportModule from './artifact-export';
import { buildArtifactFile } from './artifact-export';
import {
  ArtifactSaveButton,
  type ArtifactSaver,
  useArtifactSaver,
} from './artifact-save';
import {
  ArtifactUrlContext,
  type PublishedArtifact,
} from './published-artifact';

vi.mock('../remote/remote-session', async (importOriginal) => ({
  ...(await importOriginal<typeof remoteSessionModule>()),
  isRemoteRuntime: () => false,
}));

vi.mock('./artifact-export', async (importOriginal) => ({
  ...(await importOriginal<typeof artifactExportModule>()),
  buildArtifactFile: vi.fn(),
}));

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

describe('useArtifactSaver', () => {
  it('reads and saves the page once for two presses in the same breath, whichever control made them', async () => {
    const read = unsettled<string>();
    vi.mocked(buildArtifactFile).mockReset().mockReturnValue(read.promise);
    const saveArtifact = vi.fn(() =>
      Promise.resolve({ saved: true, path: '/tmp/Weekly-report.html' }),
    );
    vi.stubGlobal('geniro', { saveArtifact });
    let saver!: ArtifactSaver;
    function Probe(): null {
      saver = useArtifactSaver();
      return null;
    }
    ({ root } = openRoot());
    await act(async () => {
      root!.render(
        <ArtifactUrlContext.Provider value={() => 'http://127.0.0.1:1/a'}>
          <Probe />
        </ArtifactUrlContext.Provider>,
      );
    });

    await act(async () => {
      saver.save(ARTIFACT);
      saver.save(ARTIFACT);
      saver.save(ARTIFACT, 'retry');
    });
    expect(buildArtifactFile).toHaveBeenCalledTimes(1);
    expect(saver.savingFrom).toBe('save');

    await act(async () => {
      read.settle('<html></html>');
    });
    await vi.waitFor(() => expect(saver.savingFrom).toBeNull());
    expect(saveArtifact).toHaveBeenCalledTimes(1);

    await act(async () => {
      saver.save(ARTIFACT);
    });
    expect(buildArtifactFile).toHaveBeenCalledTimes(2);
    vi.unstubAllGlobals();
  });
});
