import { describe, expect, it } from 'vitest';

import { cursorFolderRefusal } from './cursor-folder-trust.utils';

describe('cursorFolderRefusal', () => {
  it('names the folder and the command that allows it, quoted for a shell', () => {
    expect(
      cursorFolderRefusal(
        "Invalid request: Workspace Trust Required: /Users/me/My Work/shop is not trusted. Run 'agent' in this folder interactively to decide, or start the ACP server with --trust, --yolo, or -f if you trust it.",
      ),
    ).toBe(
      "Cursor does not trust the folder /Users/me/My Work/shop yet, so it did not start there. To allow it, run cd '/Users/me/My Work/shop' && cursor-agent in Terminal, choose to trust the folder, then try again here.",
    );
  });

  it('is null for any other refusal', () => {
    expect(cursorFolderRefusal('Authentication required')).toBeNull();
  });
});
