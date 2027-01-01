/** A file name cut to the 255 bytes a file system allows, extension kept. */
export function fitFileName(name: string): string {
  const limit = 255;
  if (Buffer.byteLength(name) <= limit) {
    return name;
  }
  const dot = name.lastIndexOf('.');
  const extension = dot > 0 ? name.slice(dot) : '';
  let stem = dot > 0 ? name.slice(0, dot) : name;
  while (stem.length > 0 && Buffer.byteLength(stem + extension) > limit) {
    stem = stem.slice(0, -1);
  }
  return stem + extension;
}
