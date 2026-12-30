const KEPT = 200;

/** The files this window put into a message as their paths here, by that path. */
const attached = new Map<string, File>();

export function rememberAttached(path: string, file: File): void {
  attached.delete(path);
  attached.set(path, file);
  if (attached.size > KEPT) {
    attached.delete(attached.keys().next().value!);
  }
}

/**
 * `text` for an agent on another computer: every file attached here before its
 * place was chosen goes along. A path the user typed stays as typed.
 */
export async function uploadAttached(
  text: string,
  upload: (file: File) => Promise<string>,
): Promise<string> {
  let carried = text;
  const named = [...attached]
    .filter(([path]) => text.includes(path))
    // The longest first: one path may begin another.
    .toSorted(([a], [b]) => b.length - a.length);
  for (const [path, file] of named) {
    const there = await upload(file).catch((error: unknown) => {
      throw new Error(
        `${file.name} could not be sent along: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    });
    carried = carried.replaceAll(path, () => there);
  }
  return carried;
}
