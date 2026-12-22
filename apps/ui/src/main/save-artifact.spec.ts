import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  showSaveDialog: vi.fn(),
}));

vi.mock('electron', () => ({
  dialog: { showSaveDialog: mocks.showSaveDialog },
}));

const { saveArtifact } = await import('./save-artifact');

const DOC = {
  suggestedName: 'workspaces-plan',
  html: '<!doctype html><html><body><p>the page</p></body></html>',
};

let dir = '';

beforeEach(() => {
  mocks.showSaveDialog.mockReset();
  dir = mkdtempSync(join(tmpdir(), 'geniro-artifact-'));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** Answer the panel with a path, as a user who accepted or edited the name. */
function picks(name: string): string {
  const filePath = join(dir, name);
  mocks.showSaveDialog.mockResolvedValue({ canceled: false, filePath });
  return filePath;
}

describe('saveArtifact', () => {
  it('writes the document to the chosen path, byte for byte', async () => {
    const path = picks('workspaces-plan.html');

    const result = await saveArtifact(DOC);

    expect(result).toEqual({ saved: true, path });
    expect(readFileSync(path, 'utf8')).toBe(DOC.html);
  });

  it('writes ONE file — an artifact has nothing beside it', async () => {
    // The page's own CSP admits no external subresource but libraries from the
    // public CDNs, so the page has no asset of its own to gather. Nothing here
    // gathers any, and this is what would notice if a caller ever expected it.
    picks('workspaces-plan.html');

    await saveArtifact(DOC);

    expect(readdirSync(dir)).toEqual(['workspaces-plan.html']);
  });

  it('writes NOTHING when the dialog is cancelled', async () => {
    // The commonest outcome of opening a save panel, and an outcome rather
    // than a failure: the caller says nothing about it.
    mocks.showSaveDialog.mockResolvedValue({ canceled: true, filePath: '' });

    const result = await saveArtifact(DOC);

    expect(result).toEqual({ saved: false, path: null });
    expect(readdirSync(dir)).toEqual([]);
  });
});
