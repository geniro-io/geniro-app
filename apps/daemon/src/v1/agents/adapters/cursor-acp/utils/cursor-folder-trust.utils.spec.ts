import { describe, expect, it } from 'vitest';

import { cursorFolderRefusal } from './cursor-folder-trust.utils';

const SAID =
  "Invalid request: Workspace Trust Required: /Users/me/My Work/shop is not trusted. Run 'agent' in this folder interactively to decide, or start the ACP server with --trust, --yolo, or -f if you trust it.";

describe('cursorFolderRefusal', () => {
  it('names the folder and both ways to allow it, the command quoted for a shell', () => {
    expect(cursorFolderRefusal(SAID)?.message).toBe(
      "Cursor does not trust the folder /Users/me/My Work/shop yet, so it did not start there. To allow it, press Trust this folder, or run cd '/Users/me/My Work/shop' && cursor-agent in Terminal, choose to trust the folder, then try again here.",
    );
  });

  it('says what trusting it changes, and which file undoes it', () => {
    expect(
      cursorFolderRefusal(SAID, { homeDir: '/Users/me', env: {} })
        ?.untrustedFolder,
    ).toEqual({
      path: '/Users/me/My Work/shop',
      consequence:
        'Cursor will remember this folder, and the folders inside it, as trusted. To undo that later, delete ~/.cursor/projects/Users-me-My-Work-shop/.workspace-trusted.',
    });
    expect(
      cursorFolderRefusal(SAID, {
        homeDir: '/Users/me',
        env: { CURSOR_DATA_DIR: '/data/cursor' },
      })?.untrustedFolder.consequence,
    ).toContain(
      'delete /data/cursor/projects/Users-me-My-Work-shop/.workspace-trusted.',
    );
  });

  it('is null for any other refusal', () => {
    expect(cursorFolderRefusal('Authentication required')).toBeNull();
  });
});
