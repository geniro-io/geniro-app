import { realpath, stat } from 'node:fs/promises';
import { basename, dirname, relative, sep } from 'node:path';

import {
  type ScriptCallScope,
  ScriptCapabilityError,
} from '../script-capability';
import { askedPath, isWithin } from './readable-path';

/**
 * The scratchpad a CLI named, while a real folder of this user stands at
 * exactly that path: null once it is gone, or a link stands in its place or
 * above it, which would make wherever that leads the session's own.
 */
export async function standingScratchpad(
  named: string | null,
): Promise<string | null> {
  if (named === null) {
    return null;
  }
  const real = await realpath(named).catch(() => null);
  const found = real === named ? await stat(real).catch(() => null) : null;
  return found?.isDirectory() === true && found.uid === process.getuid?.()
    ? named
    : null;
}

/** Whether `path` lies where another session of the same CLI keeps its scratchpad (`<root>/<project>/<session id>/<name>`). */
function inAnotherScratchpad(path: string, own: string): boolean {
  const sessionsRoot = dirname(dirname(dirname(own)));
  const [project, , name] = relative(sessionsRoot, path).split(sep);
  return project !== '..' && name === basename(own);
}

/**
 * The folders the real path of a file call is held to: the chat's, and, for a
 * path written inside it, the session's own scratchpad. Only by its full path,
 * so the path a rule or a card is decided on names the scratchpad too.
 */
export async function fileRoots(
  path: string,
  scope: ScriptCallScope,
): Promise<readonly string[]> {
  const roots = await scope.roots();
  const [folder] = roots;
  if (folder === undefined) {
    return roots;
  }
  const asked = askedPath(path, folder);
  if (roots.some((root) => isWithin(root, asked))) {
    return roots;
  }
  const own = await scope.scratchpad();
  if (own === null) {
    return roots;
  }
  if (isWithin(own, asked)) {
    return [...roots, own];
  }
  if (inAnotherScratchpad(asked, own)) {
    throw new ScriptCapabilityError(
      `${path} is in another session's scratchpad; a script reaches only its own session's, ${own}. Share a file through this chat's folder, or reach this one with a shell command, which your CLI's own rules decide`,
    );
  }
  return roots;
}
