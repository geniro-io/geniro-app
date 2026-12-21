import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

import { compile } from 'tailwindcss';
import { describe, expect, it } from 'vitest';

const STYLES_DIR = __dirname;
const require = createRequire(join(STYLES_DIR, 'global.css'));

/**
 * jsdom evaluates neither media nor container queries, so what `compact:`,
 * `roomy:` and `tight:` mean is read from the stylesheet Tailwind builds out
 * of `global.css`.
 */
async function utilitiesFor(candidates: string[]): Promise<string> {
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
  const css = compiler.build(candidates);
  return css.slice(css.indexOf('@layer utilities'));
}

function squash(css: string): string {
  return css.replace(/\s+/g, ' ');
}

describe('the column fit variants', () => {
  it('draws compact: below sm, and inside a block container under 480px', async () => {
    const css = squash(await utilitiesFor(['compact:flex']));
    expect(css).toContain(
      '@media (width < 40rem) { .compact\\:flex { display: flex; } }',
    );
    expect(css).toContain(
      '@container block (width < 480px) { .compact\\:flex { display: flex; } }',
    );
  });

  it('draws roomy: from sm up, outside a block that judges its column or inside one from 480px', async () => {
    const css = squash(await utilitiesFor(['roomy:hidden']));
    expect(css).toContain(
      '@media (width >= 40rem) { .roomy\\:hidden:where(:not([data-fits-column] *)) { display: none; } @container block (width >= 480px) { .roomy\\:hidden { display: none; } } }',
    );
  });

  it('draws tight: only inside a block container under 320px, after compact: so it wins', async () => {
    const css = squash(
      await utilitiesFor(['tight:h-auto', 'compact:h-[16px]']),
    );
    const tight =
      '@container block (width < 320px) { .tight\\:h-auto { height: auto; } }';
    expect(css).toContain(tight);
    expect(css.indexOf(tight)).toBeGreaterThan(
      css.lastIndexOf('.compact\\:h-\\[16px\\]'),
    );
    expect(css.match(/tight\\:h-auto/g)).toHaveLength(1);
  });
});
