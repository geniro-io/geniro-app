import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

import { compile } from 'tailwindcss';

const STYLES_DIR = join(__dirname, '../styles');
const require = createRequire(join(STYLES_DIR, 'global.css'));

/** The stylesheet Tailwind builds out of `global.css` for these classes. */
export async function compiledStyles(candidates: string[]): Promise<string> {
  const compiler = await compile(
    readFileSync(join(STYLES_DIR, 'global.css'), 'utf8'),
    {
      base: STYLES_DIR,
      loadStylesheet: async (id, base) => {
        const path =
          id === 'tailwindcss'
            ? require.resolve('tailwindcss/index.css')
            : join(base, id);
        return {
          path,
          base: dirname(path),
          content: readFileSync(path, 'utf8'),
        };
      },
    },
  );
  return compiler.build(candidates);
}
