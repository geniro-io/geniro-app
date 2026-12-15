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
      press: 'Trust this folder',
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

  describe('a folder Cursor cannot tell from another', () => {
    const trusting = (
      folder: string,
      homeDir = '/Users/me',
    ): { press: string; consequence: string; message: string } => {
      const refusal = cursorFolderRefusal(
        `Invalid request: Workspace Trust Required: ${folder} is not trusted. Run`,
        { homeDir, env: {} },
      )!;
      return { ...refusal.untrustedFolder, message: refusal.message };
    };

    it('says the folder above becomes trusted whole when only other letters tell the two apart', () => {
      const said = trusting('/Users/me/Desktop/Клиент/Проект');

      expect(said.press).toBe('Trust all of Desktop');
      expect(said.message).toContain('press Trust all of Desktop, or run');
      expect(said.consequence).toBe(
        'Cursor cannot tell this folder from /Users/me/Desktop, because it reads only Latin letters and digits in a path: trusting it trusts /Users/me/Desktop and everything inside. To undo that later, delete ~/.cursor/projects/Users-me-Desktop/.workspace-trusted.',
      );
    });

    it('names the home folder without claiming everything in it, which Cursor does not trust by it', () => {
      const said = trusting('/Users/me/Проекты');

      expect(said.press).toBe('Trust this folder');
      expect(said.consequence).toBe(
        'Cursor reads only Latin letters and digits in a path, so it cannot tell this folder from /Users/me: trusting it also trusts /Users/me itself and every folder there whose name has no Latin letters or digits, but nothing else in it. To undo that later, delete ~/.cursor/projects/Users-me/.workspace-trusted.',
      );
    });

    it('warns of a look-alike when only part of the name is in other letters', () => {
      expect(trusting('/Users/me/Work/Проект 2')).toMatchObject({
        press: 'Trust this folder',
        consequence: expect.stringContaining(
          'Cursor will remember this folder, and the folders inside it, as trusted. It reads only Latin letters and digits in a path, so a folder whose path differs only in other letters becomes trusted too.',
        ),
      });
    });

    it('promises no folder inside one whose trust Cursor does not pass down', () => {
      for (const folder of ['/Users/me', '/opt/shop']) {
        expect(trusting(folder).consequence).toContain(
          'Cursor will remember this folder as trusted, but not the folders inside it.',
        );
      }
    });
  });

  it('is null for any other refusal', () => {
    expect(cursorFolderRefusal('Authentication required')).toBeNull();
  });
});
