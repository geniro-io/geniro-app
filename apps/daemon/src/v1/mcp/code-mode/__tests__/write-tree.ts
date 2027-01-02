import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

export async function writeTree(dir: string, files: Record<string, string>) {
  await Promise.all(
    Object.entries(files).map(async ([rel, content]) => {
      const full = join(dir, rel);
      await mkdir(dirname(full), { recursive: true });
      await writeFile(full, content);
    }),
  );
}
