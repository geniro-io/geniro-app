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
 * of `global.css`: which conditions wrap each utility, not how Tailwind prints
 * them.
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
  return compiler.build(candidates);
}

interface StyleRule {
  selector: string;
  conditions: string[];
  at: number;
}

function styleRules(css: string): StyleRule[] {
  const rules: StyleRule[] = [];
  const stack: string[] = [];
  let head = '';
  for (let index = 0; index < css.length; index += 1) {
    const char = css[index];
    if (char === '{') {
      stack.push(head.trim().replace(/\s+/g, ' '));
      head = '';
    } else if (char === '}') {
      const prelude = stack.pop() ?? '';
      if (!prelude.startsWith('@')) {
        rules.push({
          selector: prelude,
          conditions: stack.filter(
            (part) => part.startsWith('@') && !part.startsWith('@layer'),
          ),
          at: index,
        });
      }
      head = '';
    } else if (char === ';') {
      head = '';
    } else {
      head += char;
    }
  }
  return rules;
}

function rulesOf(css: string, className: string): StyleRule[] {
  const escaped = className.replace(/[:[\]]/g, (char) => `\\${char}`);
  return styleRules(css).filter((rule) =>
    rule.selector.includes(`.${escaped}`),
  );
}

const narrowWindow = (condition: string): boolean =>
  /^@media\b/.test(condition) &&
  /<\s*40rem|max-width:\s*39\.\d+rem/.test(condition);
const wideWindow = (condition: string): boolean =>
  /^@media\b/.test(condition) &&
  /(>=\s*40rem|min-width:\s*40rem)/.test(condition);
const blockUnder =
  (px: number) =>
  (condition: string): boolean =>
    /^@container work-block\b/.test(condition) &&
    new RegExp(`<\\s*${px}px|max-width:\\s*${px - 1}\\.\\d+px`).test(condition);
const blockFrom =
  (px: number) =>
  (condition: string): boolean =>
    /^@container work-block\b/.test(condition) &&
    new RegExp(`>=\\s*${px}px|min-width:\\s*${px}px`).test(condition);

function shapes(rules: StyleRule[]): string[] {
  return rules.map((rule) =>
    rule.conditions
      .map((condition) =>
        narrowWindow(condition)
          ? 'window<sm'
          : wideWindow(condition)
            ? 'window>=sm'
            : blockUnder(480)(condition)
              ? 'block<480'
              : blockFrom(480)(condition)
                ? 'block>=480'
                : blockUnder(320)(condition)
                  ? 'block<320'
                  : `other:${condition}`,
      )
      .concat(rule.selector.includes('data-fits-column') ? ['outside'] : [])
      .join(' & '),
  );
}

describe('the column fit variants', () => {
  it('draws compact: below sm, or inside a work block under 480px', async () => {
    const css = await utilitiesFor(['compact:flex']);
    expect(shapes(rulesOf(css, 'compact:flex')).sort()).toEqual([
      'block<480',
      'window<sm',
    ]);
  });

  it('draws roomy: from sm up, outside a block that judges its column or inside one from 480px', async () => {
    const css = await utilitiesFor(['roomy:hidden']);
    const rules = rulesOf(css, 'roomy:hidden');
    expect(shapes(rules).sort()).toEqual([
      'window>=sm & block>=480',
      'window>=sm & outside',
    ]);
    expect(
      rules.find((rule) => rule.selector.includes('data-fits-column'))
        ?.selector,
    ).toMatch(/:not\(\[data-fits-column\] \*\)/);
  });

  it('draws tight: only inside a work block under 320px, after compact: so it wins', async () => {
    const css = await utilitiesFor(['tight:h-auto', 'compact:h-[16px]']);
    const tight = rulesOf(css, 'tight:h-auto');
    expect(shapes(tight)).toEqual(['block<320']);
    const compact = rulesOf(css, 'compact:h-[16px]');
    expect(compact).toHaveLength(2);
    expect(tight[0]!.at).toBeGreaterThan(
      Math.max(...compact.map((rule) => rule.at)),
    );
  });
});
