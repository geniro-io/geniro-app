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

const { saveMemoryExport } = await import('./save-memory-export');
const { saveKnowledgeExport } = await import('./save-knowledge-export');

const MARKDOWN = '# Memory\n\n- prefers pnpm\n';

let dir = '';

beforeEach(() => {
  mocks.showSaveDialog.mockReset();
  dir = mkdtempSync(join(tmpdir(), 'geniro-memory-export-'));
});

afterEach(() => {
  vi.useRealTimers();
  rmSync(dir, { recursive: true, force: true });
});

function picks(name: string): string {
  const filePath = join(dir, name);
  mocks.showSaveDialog.mockResolvedValue({ canceled: false, filePath });
  return filePath;
}

describe('saveKnowledgeExport', () => {
  it('suggests the daemon’s name and writes the text there', async () => {
    const path = picks('release-checklist.md');

    await saveKnowledgeExport({
      suggestedName: 'release-checklist.md',
      markdown: MARKDOWN,
    });

    const options = mocks.showSaveDialog.mock.calls[0]![0] as {
      defaultPath: string;
    };
    expect(options.defaultPath).toBe('release-checklist.md');
    expect(readFileSync(path, 'utf8')).toBe(MARKDOWN);
  });
});

describe('saveMemoryExport', () => {
  it('writes the text to the chosen path, byte for byte', async () => {
    const path = picks('notes.md');

    const result = await saveMemoryExport(MARKDOWN);

    expect(result).toEqual({ saved: true, path });
    expect(readFileSync(path, 'utf8')).toBe(MARKDOWN);
  });

  it('writes nothing and reports cancelled when the dialog is cancelled', async () => {
    mocks.showSaveDialog.mockResolvedValue({ canceled: true, filePath: '' });

    const result = await saveMemoryExport(MARKDOWN);

    expect(result).toEqual({ saved: false, path: null });
    expect(readdirSync(dir)).toEqual([]);
  });
});
