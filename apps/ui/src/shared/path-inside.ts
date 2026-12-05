/** Whether `path` is `folder` itself or lies anywhere under it; a sibling sharing its name prefix is not. */
export function pathIsInside(path: string, folder: string): boolean {
  return (
    path === folder ||
    path.startsWith(folder.endsWith('/') ? folder : `${folder}/`)
  );
}
