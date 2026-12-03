import { isAbsolute } from 'node:path';

/** An absolute `.yaml` or `.yml` path: the only kind a team import or export takes. */
export function isAbsoluteYamlPath(path: string): boolean {
  return isAbsolute(path) && /\.ya?ml$/i.test(path);
}
