import { homedir } from 'node:os';
import { basename, dirname, join, sep } from 'node:path';

import { shellLine } from '../../../../handoff/utils/shell-line';
import type { UntrustedFolder } from '../../adapter.types';
import {
  CURSOR_FOLDER_REFUSAL_PATTERN,
  CURSOR_TRUST_MARKER_FILE,
} from '../cursor-acp.const';
import {
  type CursorDataDirSeed,
  cursorProjectsDir,
  realPath,
} from './cursor-data-dir.utils';
import { cursorProjectKey } from './cursor-delegate-transcript.utils';

/** A letter or digit of a path that {@link cursorProjectKey} drops. */
const UNREAD_LETTER = /(?!\p{ASCII})[\p{L}\p{M}\p{N}]/u;

/**
 * Whether Cursor passes a folder's trust down to the folders inside it: never
 * for the home folder, one above it, or a path of fewer than three names.
 */
function passesTrustDown(folder: string, home: string): boolean {
  return (
    folder !== home &&
    !home.startsWith(`${folder}${sep}`) &&
    folder.split(sep).filter(Boolean).length >= 3
  );
}

/**
 * What one `--trust` run in `path` really trusts. The marker is filed under
 * {@link cursorProjectKey}, so it is also the marker of every folder of the
 * same key: `Desktop/Проект` and `Desktop` share one.
 */
function trustReach(
  path: string,
  home: string,
): {
  /** The highest folder trusted with everything inside it. */
  whole: string | null;
  /** A folder above that is trusted too, but not what is inside it. */
  alone: string | null;
} {
  const key = cursorProjectKey(path);
  let whole = passesTrustDown(path, home) ? path : null;
  let alone: string | null = null;
  let below = path;
  for (
    let above = dirname(path);
    above !== below && cursorProjectKey(above) === key;
    above = dirname(above)
  ) {
    if (passesTrustDown(above, home)) {
      whole = above;
    } else {
      alone = above;
    }
    below = above;
  }
  return { whole, alone };
}

function trustWords(
  path: string,
  home: string,
): Pick<UntrustedFolder, 'press' | 'consequence'> {
  const press = 'Trust this folder';
  const { whole, alone } = trustReach(path, home);
  if (alone !== null) {
    return {
      press,
      consequence: `Cursor reads only Latin letters and digits in a path, so it cannot tell this folder from ${alone}: trusting it also trusts ${alone} itself and every folder there whose name has no Latin letters or digits, but nothing else in it.`,
    };
  }
  if (whole !== null && whole !== path) {
    return {
      press: `Trust all of ${basename(whole)}`,
      consequence: `Cursor cannot tell this folder from ${whole}, because it reads only Latin letters and digits in a path: trusting it trusts ${whole} and everything inside.`,
    };
  }
  return {
    press,
    consequence: [
      whole === null
        ? 'Cursor will remember this folder as trusted, but not the folders inside it.'
        : 'Cursor will remember this folder, and the folders inside it, as trusted.',
      ...(UNREAD_LETTER.test(path)
        ? [
            'It reads only Latin letters and digits in a path, so a folder whose path differs only in other letters becomes trusted too.',
          ]
        : []),
    ].join(' '),
  };
}

/**
 * The CLI's refusal to work in an untrusted folder, in words and with the
 * folder the user may trust, or null for any other message.
 *
 * Measured on 2026.12.14-b001b4d with a throwaway home: one `--trust` run
 * writes the marker, after which the folder and every folder inside it open
 * without the flag, a folder above it or beside it under the same prefix does
 * not — unless the two share a marker ({@link trustReach}) — and deleting the
 * marker brings the refusal back.
 */
export function cursorFolderRefusal(
  message: string,
  where: Pick<CursorDataDirSeed, 'homeDir' | 'env'> = {},
): { message: string; untrustedFolder: UntrustedFolder } | null {
  const folder = CURSOR_FOLDER_REFUSAL_PATTERN.exec(message)?.[1];
  if (folder === undefined) {
    return null;
  }
  const path = realPath(folder);
  const marker = join(
    cursorProjectsDir(where),
    cursorProjectKey(path),
    CURSOR_TRUST_MARKER_FILE,
  );
  const home = where.homeDir ?? homedir();
  const { press, consequence } = trustWords(path, home);
  return {
    message: `Cursor does not trust the folder ${folder} yet, so it did not start there. To allow it, press ${press}, or run ${shellLine('cd', [folder])} && cursor-agent in Terminal, choose to trust the folder, then try again here.`,
    untrustedFolder: {
      path,
      press,
      consequence: `${consequence} To undo that later, delete ${marker.startsWith(`${home}${sep}`) ? `~${marker.slice(home.length)}` : marker}.`,
    },
  };
}
