import { chmodSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { atomicWriteSync } from '../../../utils/atomic-file';
import type { McpServerCommand } from '../services/mcp-server-processes.service';
import { resolvedByNpm } from './npx-from-cache';

const FOLDER_ENV = 'GENIRO_MCP_FOLDER';
const PACKAGE_FILE = 'package.json';
const SHELL_FILE = 'server-shell.sh';

const PACKAGE_TEXT = `${JSON.stringify({ name: 'geniro-mcp-servers', private: true })}\n`;

/** Only the npm started in this file's folder is the server's: an `npx` of a package's install script stays where it was called. */
const SHELL_TEXT = [
  '#!/bin/sh',
  `folder=$${FOLDER_ENV}`,
  `unset ${FOLDER_ENV} npm_config_script_shell`,
  'if [ "$npm_lifecycle_event" = npx ] && [ . -ef "${0%/*}" ]; then',
  '  cd "$folder" || exit 1',
  '  INIT_CWD=$folder',
  '  export INIT_CWD',
  'fi',
  'exec /bin/sh "$@"',
  '',
].join('\n');

/**
 * The same npx server, found by npm in `dir` but still started in its own
 * folder. `npx --prefix` is not enough: it leaves the folder's
 * `node_modules/.bin` on PATH, where a `node` or `sh` would run instead.
 */
export function npxInOwnFolder(
  command: McpServerCommand,
  dir: string,
): McpServerCommand {
  if (!resolvedByNpm(command)) {
    return command;
  }
  const shell = join(dir, SHELL_FILE);
  mkdirSync(dir, { recursive: true });
  writeOnce(join(dir, PACKAGE_FILE), PACKAGE_TEXT);
  writeOnce(shell, SHELL_TEXT);
  chmodSync(shell, 0o755);
  return {
    ...command,
    env: {
      ...command.env,
      npm_config_script_shell: shell,
      [FOLDER_ENV]: command.folder,
    },
    folder: dir,
  };
}

function writeOnce(path: string, text: string): void {
  if (!existsSync(path) || readFileSync(path, 'utf8') !== text) {
    atomicWriteSync(path, text);
  }
}
