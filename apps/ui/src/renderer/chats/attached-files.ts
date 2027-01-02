/**
 * `text` for an agent on another computer: each file its draft holds as attached
 * stands where that computer can open it. A path nobody attached stays as typed.
 */
export async function carryAttached(
  text: string,
  files: readonly string[],
  carry: (path: string) => Promise<string>,
): Promise<string> {
  let carried = text;
  // The longest first: one path may begin another.
  for (const path of files.toSorted((a, b) => b.length - a.length)) {
    if (!carried.includes(path)) {
      continue;
    }
    const there = await carry(path).catch((error: unknown) => {
      throw new Error(
        `${path.split('/').at(-1)} could not be sent along: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    });
    carried = carried.replaceAll(path, () => there);
  }
  return carried;
}
