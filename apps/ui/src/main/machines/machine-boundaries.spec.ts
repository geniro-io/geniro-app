import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

/** The one file that names every provider. */
const LIST = 'machine-providers.ts';

const files = readdirSync(__dirname, { withFileTypes: true });
const providers = files
  .filter((entry) => entry.isDirectory())
  .map(({ name }) => name);

describe('main/machines', () => {
  it('knows the folder of a provider in the list of them alone', () => {
    expect(providers).toContain('own-server');
    const knowing = files
      .map(({ name }) => name)
      .filter((name) => name.endsWith('.ts') && !name.endsWith('.spec.ts'))
      .filter((name) =>
        providers.some((folder) =>
          readFileSync(join(__dirname, name), 'utf8').includes(`./${folder}/`),
        ),
      );
    expect(knowing).toEqual([LIST]);
  });
});
