import { resolveValidDirectory } from '../../agents/utils/resolve-directory';

/** A card's folder, canonicalized and refused when it is missing: no run can work in one. */
export function resolveTaskFolder(folder: string): string {
  return resolveValidDirectory(folder, {
    errorCode: 'INVALID_TASK_FOLDER',
    noun: 'task folder',
  });
}
