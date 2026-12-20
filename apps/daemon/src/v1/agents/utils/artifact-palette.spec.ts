// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  ARTIFACT_COMPONENTS_PALETTE_SCRIPT,
  ARTIFACT_PALETTE_SCRIPT,
} from './artifact-palette';
import { themeVar } from './artifact-runtime';

const run = (): void => {
  const script = new Function(ARTIFACT_PALETTE_SCRIPT) as () => void;
  script();
};

const page = (css: string, body: string): CSSStyleSheet => {
  document.head.innerHTML = `<style id="page">${css}</style><style data-geniro="kit">.g-card { background: #ffffff; }</style>`;
  document.body.innerHTML = body;
  return (document.getElementById('page') as HTMLStyleElement).sheet!;
};

const ruleOf = (sheet: CSSStyleSheet, selector: string): CSSStyleDeclaration =>
  (
    Array.from(sheet.cssRules).find(
      (rule) => (rule as CSSStyleRule).selectorText === selector,
    ) as CSSStyleRule
  ).style;

const PAPER = `
body { background: #f5efe0; color: #3b2f2f; }
h1 { color: #8b1e3f; }
.lede { color: #7a6a5a; }
.card { background: #fffaf0; border: 1px solid #d8c9a8; border-radius: 12px; }
.raised { background: #ffffff; }
.band { background: #3b2f2f; }
.btn { background: #8b1e3f; color: #fff; border-radius: 1px; }
.btn:hover { background: #f5efe0; }
a { color: #8b1e3f; }
.ok { background: #e3f1e0; color: #2f6b2a; }
.bad { color: #dc2626; }
.hero { background: #171717 url(hero.png); }
.token { color: var(--geniro-fg, #171717); }
`;
const PAPER_BODY =
  '<h1>Notes</h1><p class="lede">x</p><div class="card"><a href="#">a</a><button class="btn">b</button></div>';

// The page script's observers outlive their test: they are disconnected before the document is torn down.
const observers: MutationObserver[] = [];

beforeEach(() => {
  const Native = window.MutationObserver;
  vi.stubGlobal(
    'MutationObserver',
    class extends Native {
      constructor(callback: MutationCallback) {
        super(callback);
        observers.push(this);
      }
    },
  );
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
    function (this: HTMLElement) {
      return DOMRect.fromRect({
        width: Number(this.dataset.w ?? 0),
        height: Number(this.dataset.h ?? 0),
      });
    },
  );
});

afterEach(() => {
  observers.splice(0).forEach((observer) => observer.disconnect());
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.head.innerHTML = '';
  document.body.innerHTML = '';
  document.documentElement.removeAttribute('style');
});

describe('ARTIFACT_PALETTE_SCRIPT', () => {
  it('maps a page’s own colours to the app’s tokens by the role each plays', () => {
    const sheet = page(PAPER, PAPER_BODY);
    run();

    expect(ruleOf(sheet, 'body').getPropertyValue('background-color')).toBe(
      'transparent',
    );
    expect(ruleOf(sheet, 'body').getPropertyValue('color')).toContain(
      '--geniro-fg',
    );
    expect(ruleOf(sheet, '.lede').getPropertyValue('color')).toContain(
      '--geniro-muted',
    );
    expect(ruleOf(sheet, '.card').cssText).toContain('--geniro-border');
    expect(ruleOf(sheet, '.card').getPropertyValue('background-color')).toBe(
      'transparent',
    );
    expect(
      ruleOf(sheet, '.raised').getPropertyValue('background-color'),
    ).toContain('--geniro-surface');
    expect(
      ruleOf(sheet, '.band').getPropertyValue('background-color'),
    ).toContain('--geniro-fg');
  });

  it('reads the page’s most used accent as the app’s accent, and a status hue as its status token', () => {
    const sheet = page(PAPER, PAPER_BODY);
    run();

    expect(ruleOf(sheet, 'h1').getPropertyValue('color')).toContain(
      '--geniro-primary',
    );
    expect(
      ruleOf(sheet, '.btn').getPropertyValue('background-color'),
    ).toContain('--geniro-primary');
    expect(ruleOf(sheet, '.btn').getPropertyValue('color')).toContain(
      '--geniro-primary-fg',
    );
    expect(ruleOf(sheet, '.ok').getPropertyValue('color')).toContain(
      '--geniro-success',
    );
    expect(ruleOf(sheet, '.ok').getPropertyValue('background-color')).toMatch(
      /^color-mix\(in srgb, var\(--geniro-success, [^)]*\) 14%, transparent\)$/,
    );
    expect(ruleOf(sheet, '.bad').getPropertyValue('color')).toContain(
      '--geniro-danger',
    );
  });

  it('keeps a state rule visible where its colour matches the ground', () => {
    const sheet = page(PAPER, PAPER_BODY);
    run();

    expect(
      ruleOf(sheet, '.btn:hover').getPropertyValue('background-color'),
    ).toContain('--geniro-subtle');
  });

  it('gives a corner radius in the usual range the app’s radius and leaves a hairline one', () => {
    const sheet = page(PAPER, PAPER_BODY);
    run();

    expect(ruleOf(sheet, '.card').cssText).toContain('--geniro-radius');
    expect(ruleOf(sheet, '.btn').cssText).not.toContain('--geniro-radius');
  });

  it('leaves a picture, a token the page already reads and Geniro’s own sheets as written', () => {
    const sheet = page(PAPER, PAPER_BODY);
    run();

    expect(ruleOf(sheet, '.hero').cssText).toContain('url(');
    expect(ruleOf(sheet, '.token').getPropertyValue('color')).toBe(
      'var(--geniro-fg, #171717)',
    );
    const kit = (
      document.querySelector('style[data-geniro="kit"]') as HTMLStyleElement
    ).sheet!;
    expect((kit.cssRules[0] as CSSStyleRule).style.cssText).not.toContain(
      '--geniro-',
    );
  });

  it('changes nothing on a second pass', () => {
    const sheet = page(PAPER, PAPER_BODY);
    run();
    const once = Array.from(sheet.cssRules, (rule) => rule.cssText).join('\n');
    run();
    expect(Array.from(sheet.cssRules, (rule) => rule.cssText).join('\n')).toBe(
      once,
    );
  });

  it('rewrites a style attribute, also on an element the page adds later, but not inside an SVG', async () => {
    page(
      PAPER,
      `${PAPER_BODY}<div id="inline" style="color: #dc2626"></div><svg><rect id="drawn" style="fill: #dc2626; color: #dc2626"></rect></svg>`,
    );
    run();
    const later = document.createElement('div');
    later.setAttribute('style', 'border: 1px solid #d8c9a8');
    document.body.append(later);
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 0);
    });

    expect(
      (document.getElementById('inline') as HTMLElement).style.color,
    ).toContain('--geniro-danger');
    expect(later.style.cssText).toContain('--geniro-border');
    expect(document.getElementById('drawn')!.getAttribute('style')).toBe(
      'fill: #dc2626; color: #dc2626',
    );
  });
});

describe('ARTIFACT_PALETTE_SCRIPT on custom properties and translucent fills', () => {
  const settle = (): Promise<void> =>
    new Promise<void>((resolve) => {
      setTimeout(resolve, 0);
    });

  it('leaves the host’s tokens on the root and a page’s own custom properties as written, so a radius read without a fallback stays 8px', async () => {
    document.documentElement.style.setProperty('--geniro-radius', '8px');
    const sheet = page(
      ':root { --card-radius: 12px; } .card { border-radius: var(--geniro-radius); } .own { border-radius: var(--card-radius); }',
      '<div class="card own"></div>',
    );
    run();

    expect(
      document.documentElement.style.getPropertyValue('--geniro-radius'),
    ).toBe('8px');
    expect(ruleOf(sheet, ':root').getPropertyValue('--card-radius')).toBe(
      '12px',
    );
    expect(ruleOf(sheet, '.card').getPropertyValue('border-radius')).toBe(
      'var(--geniro-radius)',
    );
    expect(ruleOf(sheet, '.own').getPropertyValue('border-radius')).toContain(
      '--geniro-radius',
    );

    document.documentElement.style.setProperty('--geniro-radius', '10px');
    await settle();
    expect(
      document.documentElement.style.getPropertyValue('--geniro-radius'),
    ).toBe('10px');
  });

  it('keeps a dark translucent scrim translucent and black on a light page, and a faint hover shade a visible panel', () => {
    const sheet = page(
      'body { background: #ffffff; } .scrim { background: rgba(0,0,0,.45); } .tailwind { background: rgb(15 23 42 / .6); } .row:hover { background: rgba(0,0,0,.05); }',
      '<div class="scrim"></div><div class="tailwind"></div><div class="row"></div>',
    );
    run();

    expect(ruleOf(sheet, '.scrim').getPropertyValue('background-color')).toBe(
      'rgba(0, 0, 0, 0.45)',
    );
    expect(
      ruleOf(sheet, '.tailwind').getPropertyValue('background-color'),
    ).toBe('rgba(15, 23, 42, 0.6)');
    expect(
      ruleOf(sheet, '.row:hover').getPropertyValue('background-color'),
    ).toContain('--geniro-subtle');
  });

  it.each(['#ffffff', '#f3f4f6', '#faf6ec'])(
    'keeps a black veil of every weight translucent over a %s page',
    (ground) => {
      const alphas = ['.3', '.4', '.45', '.75'];
      const sheet = page(
        `body { background: ${ground}; } ${alphas.map((a) => `.v${a.slice(1)} { background: rgba(0,0,0,${a}); }`).join(' ')}`,
        alphas.map((a) => `<div class="v${a.slice(1)}"></div>`).join(''),
      );
      run();

      for (const alpha of alphas) {
        expect(
          ruleOf(sheet, `.v${alpha.slice(1)}`).getPropertyValue(
            'background-color',
          ),
        ).toBe(`rgba(0, 0, 0, ${alpha.startsWith('.') ? `0${alpha}` : alpha})`);
      }
    },
  );

  it.each(['#ffffff', '#f3f4f6'])(
    'maps a dark translucent tooltip over a %s page like any fill, since its text has nothing to read on in both themes if the veil stays',
    (ground) => {
      const sheet = page(
        `body { background: ${ground}; color: #111111; } .tip { background: rgba(0,0,0,.75); color: #ffffff; }`,
        '<div class="tip">a</div>',
      );
      run();

      expect(
        ruleOf(sheet, '.tip').getPropertyValue('background-color'),
      ).toMatch(/^var\(--geniro-fg, /);
      expect(ruleOf(sheet, '.tip').getPropertyValue('color')).toMatch(
        /^var\(--geniro-primary-fg, /,
      );
    },
  );

  it.each(['#0f172a', '#111111'])(
    'keeps a black veil with no text on it over a dark %s page, and maps a dark panel that holds text, whose light text would vanish on a light theme',
    (ground) => {
      const sheet = page(
        `body { background: ${ground}; color: #e2e8f0; } .scrim { background: rgba(0,0,0,.45); } .heavy { background: rgba(0,0,0,.6); } .panel { background: rgba(0,0,0,.3); color: #e2e8f0; }`,
        '<div class="scrim"></div><div class="heavy"></div><div class="panel">code</div>',
      );
      run();

      expect(ruleOf(sheet, '.scrim').getPropertyValue('background-color')).toBe(
        'rgba(0, 0, 0, 0.45)',
      );
      expect(ruleOf(sheet, '.heavy').getPropertyValue('background-color')).toBe(
        'rgba(0, 0, 0, 0.6)',
      );
      expect(
        ruleOf(sheet, '.panel').getPropertyValue('background-color'),
      ).toMatch(/^(transparent|var\(--geniro-(surface|subtle), )/);
      expect(ruleOf(sheet, '.panel').getPropertyValue('color')).toMatch(
        /^var\(--geniro-(fg|muted), /,
      );
    },
  );

  it('keeps the veil that wraps a dialog on a dark page, where the text stands on the dialog and not on the veil', () => {
    const sheet = page(
      'body { background: #0f172a; color: #e2e8f0; } .overlay { background: rgba(0,0,0,.5); } .modal { background: #1e293b; color: #ffffff; }',
      '<div class="overlay"><div class="modal">Sure?</div></div>',
    );
    run();

    expect(ruleOf(sheet, '.overlay').getPropertyValue('background-color')).toBe(
      'rgba(0, 0, 0, 0.5)',
    );
    expect(
      ruleOf(sheet, '.modal').getPropertyValue('background-color'),
    ).toMatch(/^var\(--geniro-(surface|subtle), /);
    expect(ruleOf(sheet, '.modal').getPropertyValue('color')).toMatch(
      /^var\(--geniro-fg, /,
    );
  });

  it('gives a dark page’s translucent surface the surface token and its text the body colour, since it barely darkens the page', () => {
    const sheet = page(
      'body { background: #0f172a; color: #e2e8f0; } .card { background: rgba(30,41,59,.7); color: #e2e8f0; } .tail { background: rgb(15 23 42 / .6); color: #cbd5e1; }',
      '<div class="card">a</div><div class="tail">b</div>',
    );
    run();

    for (const selector of ['.card', '.tail']) {
      expect(
        ruleOf(sheet, selector).getPropertyValue('background-color'),
      ).toMatch(/^(transparent|var\(--geniro-(surface|subtle), )/);
      expect(ruleOf(sheet, selector).getPropertyValue('color')).toMatch(
        /^var\(--geniro-(fg|muted), /,
      );
    }
  });
});

describe('ARTIFACT_PALETTE_SCRIPT on elements of different sizes', () => {
  const AREAS = `
body { background: #ffffff; color: #111111; }
.hero { background: #4338ca; color: #ffffff; }
.btn { background: #4338ca; color: #ffffff; }
.panel { background: #1e1b4b; border: 1px solid #4338ca; }
.chip { border: 1px solid #4338ca; }
`;
  const AREAS_BODY =
    '<div class="hero" data-w="800" data-h="200"><h1>Deploy</h1></div><div class="panel" data-w="240" data-h="100">x</div><button class="btn" data-w="90" data-h="36">Go</button><span class="chip" data-w="60" data-h="22">y</span>';

  it('gives an area a light tint with body text, and keeps the solid fill for a control', () => {
    const sheet = page(AREAS, AREAS_BODY);
    document.body.dataset.w = '1000';
    run();

    expect(ruleOf(sheet, '.hero').getPropertyValue('background-color')).toMatch(
      /^color-mix\(in srgb, var\(--geniro-primary, [^)]*\) 6%, var\(--geniro-surface, [^)]*\)\)$/,
    );
    expect(ruleOf(sheet, '.hero').getPropertyValue('color')).toContain(
      '--geniro-fg',
    );
    expect(ruleOf(sheet, '.btn').getPropertyValue('background-color')).toMatch(
      /^var\(--geniro-primary, /,
    );
    expect(ruleOf(sheet, '.btn').getPropertyValue('color')).toContain(
      '--geniro-primary-fg',
    );
  });

  it('softens an accent border around an area, and keeps it on a small control', () => {
    const sheet = page(AREAS, AREAS_BODY);
    document.body.dataset.w = '1000';
    run();

    expect(ruleOf(sheet, '.panel').cssText).toMatch(
      /border[^;]*color-mix\(in srgb, var\(--geniro-primary, [^)]*\) 25%, var\(--geniro-border, /,
    );
    expect(ruleOf(sheet, '.chip').cssText).not.toContain('40%');
    expect(ruleOf(sheet, '.chip').cssText).toContain('--geniro-primary');
  });

  it('keeps a fill on a status pill whose own fill is close to a tinted ground', () => {
    const sheet = page(
      'body { background: #f5efe0; color: #3b2f2f; } .warn { background: #fbecc8; color: #8a5a00; } .plain { background: #f3ecdc; }',
      '<span class="warn" data-w="56" data-h="22">At risk</span><div class="plain" data-w="56" data-h="22">x</div>',
    );
    run();

    expect(ruleOf(sheet, '.warn').getPropertyValue('background-color')).toMatch(
      /^color-mix\(in srgb, var\(--geniro-warning, [^)]*\) 14%, transparent\)$/,
    );
    expect(ruleOf(sheet, '.plain').getPropertyValue('background-color')).toBe(
      'transparent',
    );
  });
});

describe('ARTIFACT_PALETTE_SCRIPT on dark warm colours and status fills', () => {
  it('reads a dark brown as ink in a border and in text alike, never as a status', () => {
    const sheet = page(
      'body { background: #f5efe0; color: #3b2f2f; } .btn { border: 2px solid #8b1e3f; color: #8b1e3f; } .btn.sel { border: 2px solid #5a3e36; color: #5a3e36; }',
      '<button class="btn" data-w="90" data-h="36">a</button><button class="btn sel" data-w="90" data-h="36">b</button>',
    );
    run();

    const sel = ruleOf(sheet, '.btn.sel');
    expect(sel.getPropertyValue('color')).toMatch(/^var\(--geniro-fg, /);
    expect(sel.cssText).toMatch(/border[^;]*var\(--geniro-fg, /);
    expect(sel.cssText).not.toContain('--geniro-danger');
  });

  it('turns a solid status fill on a pill or a band into a tint with status text, and keeps it solid on a control or a bar', () => {
    const sheet = page(
      'body { background: #ffffff; color: #111111; } h1 { color: #4338ca; } .band { background: #16a34a; color: #ffffff; } .delete { background: #dc2626; color: #ffffff; } .bar { background: #16a34a; }',
      '<h1>Report</h1><div class="bar" data-w="300" data-h="8"></div><span id="pill" style="background: #dc2626; color: #ffffff; border-radius: 999px" data-w="60" data-h="22">Failed</span><div class="band" data-w="800" data-h="52">Deployed</div><button class="delete" data-w="90" data-h="36">Delete</button>',
    );
    document.body.dataset.w = '1000';
    run();

    const pill = document.getElementById('pill')!.style;
    expect(pill.cssText).toMatch(
      /background[^;]*color-mix\(in srgb, var\(--geniro-danger, [^)]*\) 14%, transparent\)/,
    );
    expect(pill.getPropertyValue('color')).toMatch(/^var\(--geniro-danger, /);
    expect(ruleOf(sheet, '.band').getPropertyValue('background-color')).toMatch(
      /^color-mix\(in srgb, var\(--geniro-success, [^)]*\) 14%, transparent\)$/,
    );
    expect(ruleOf(sheet, '.band').getPropertyValue('color')).toMatch(
      /^var\(--geniro-fg, /,
    );
    expect(
      ruleOf(sheet, '.delete').getPropertyValue('background-color'),
    ).toMatch(/^var\(--geniro-danger, /);
    expect(ruleOf(sheet, '.bar').getPropertyValue('background-color')).toMatch(
      /^var\(--geniro-success, /,
    );
  });

  it('gives a label filled with the accent a tint of it and accent text', () => {
    const sheet = page(
      'body { background: #ffffff; color: #111111; } h1 { color: #4338ca; } .badge { background: #4338ca; color: #ffffff; }',
      '<h1>Report</h1><span class="badge" data-w="40" data-h="20">New</span>',
    );
    run();

    expect(
      ruleOf(sheet, '.badge').getPropertyValue('background-color'),
    ).toMatch(/^color-mix\(in srgb, var\(--geniro-primary, /);
    expect(ruleOf(sheet, '.badge').getPropertyValue('color')).toMatch(
      /^var\(--geniro-primary, /,
    );
  });
});

describe('ARTIFACT_COMPONENTS_PALETTE_SCRIPT', () => {
  const runComponents = (): void => {
    (new Function(ARTIFACT_COMPONENTS_PALETTE_SCRIPT) as () => void)();
  };
  const COMPONENTS_SHEET = [
    ':root { --geniro-radius: 8px; --geniro-card-radius: 8px; }',
    ':where(g-card) { border-radius: var(--geniro-radius, 8px); background: var(--geniro-surface, #ffffff); }',
    ':where(g-scrim) { background: rgb(0 0 0 / .45); }',
    ':where(g-badge[tone="success"]) { background: color-mix(in srgb, var(--geniro-success, #0f8546) 16%, transparent); }',
  ].join('\n');
  const texts = (sheet: CSSStyleSheet): string[] =>
    Array.from(sheet.cssRules, (rule) => rule.cssText);

  it('leaves the components’ own sheet — a card radius, a dark translucent scrim, a tint and every --geniro- property — exactly as written, in both themes', () => {
    for (const ground of ['#fcfcfc', '#121212']) {
      document.head.innerHTML = `<style data-geniro="kit">${COMPONENTS_SHEET}</style>`;
      document.body.innerHTML =
        '<g-card data-w="300" data-h="120"><h3>Card</h3><g-badge tone="success">Done</g-badge></g-card><g-scrim></g-scrim>';
      document.body.style.background = ground;
      const kit = (
        document.querySelector('style[data-geniro="kit"]') as HTMLStyleElement
      ).sheet!;
      const before = texts(kit);

      runComponents();

      expect(texts(kit)).toEqual(before);
      const rule = (selector: string): CSSStyleDeclaration =>
        (
          Array.from(kit.cssRules).find(
            (found) => (found as CSSStyleRule).selectorText === selector,
          ) as CSSStyleRule
        ).style;
      expect(rule(':where(g-card)').getPropertyValue('border-radius')).toBe(
        'var(--geniro-radius, 8px)',
      );
      expect(rule(':where(g-scrim)').getPropertyValue('background')).toBe(
        'rgba(0, 0, 0, 0.45)',
      );
      expect(rule(':root').getPropertyValue('--geniro-radius').trim()).toBe(
        '8px',
      );
      expect(document.querySelectorAll('[style]')).toHaveLength(1);
      document.body.removeAttribute('style');
    }
  });

  it('leaves a g-custom block’s own sheet and style attributes as written, where the legacy palette rewrites them', () => {
    const custom =
      '<g-custom><style id="own">.x { color: #dc2626; background: #ffffff; }</style><p class="x" id="inline" style="color: #dc2626">x</p></g-custom>';
    const ownRule = (): CSSStyleDeclaration =>
      (
        (document.getElementById('own') as HTMLStyleElement).sheet!
          .cssRules[0] as CSSStyleRule
      ).style;

    page(PAPER, `${PAPER_BODY}${custom}`);
    runComponents();
    expect(ownRule().getPropertyValue('color')).not.toContain('--geniro-');
    expect(
      (document.getElementById('inline') as HTMLElement).style.color,
    ).not.toContain('--geniro-');

    observers.splice(0).forEach((observer) => observer.disconnect());
    page(PAPER, `${PAPER_BODY}${custom}`);
    run();
    expect(ownRule().getPropertyValue('color')).toContain('--geniro-');
  });
});

describe('ARTIFACT_PALETTE_SCRIPT, every page against both Geniro themes', () => {
  type Rgba = { r: number; g: number; b: number; a: number };
  const DARK_THEME: Record<string, string> = {
    fg: '#ededed',
    muted: '#a1a1a1',
    bg: '#181818',
    surface: '#212121',
    subtle: '#262626',
    border: '#2a2a2a',
    primary: '#f2f2f2',
    'primary-fg': '#141414',
  };

  const colourOf = (value: string, theme: 'light' | 'dark'): Rgba => {
    const text = value.trim().toLowerCase();
    const token = /^var\(--geniro-([a-z-]+),\s*(.+)\)$/.exec(text);
    if (token) {
      const dark = theme === 'dark' ? DARK_THEME[token[1]!] : undefined;
      return colourOf(dark ?? token[2]!, theme);
    }
    if (text === 'transparent') {
      return { r: 0, g: 0, b: 0, a: 0 };
    }
    const mix = /^color-mix\(in srgb,\s*(.+)\)$/.exec(text);
    if (mix) {
      const parts: string[] = [];
      let depth = 0;
      let from = 0;
      for (let i = 0; i < mix[1]!.length; i += 1) {
        const ch = mix[1]![i];
        depth += ch === '(' ? 1 : ch === ')' ? -1 : 0;
        if (ch === ',' && depth === 0) {
          parts.push(mix[1]!.slice(from, i));
          from = i + 1;
        }
      }
      parts.push(mix[1]!.slice(from));
      const first = /^(.*)\s+([\d.]+)%$/.exec(parts[0]!.trim())!;
      const share = +first[2]! / 100;
      const a = colourOf(first[1]!, theme);
      const b = colourOf(parts[1]!, theme);
      const alpha = share * a.a + (1 - share) * b.a;
      const weigh = (x: number, y: number): number =>
        (share * a.a * x + (1 - share) * b.a * y) / alpha;
      return {
        r: weigh(a.r, b.r),
        g: weigh(a.g, b.g),
        b: weigh(a.b, b.b),
        a: alpha,
      };
    }
    const hex = /^#([0-9a-f]{6})$/.exec(text);
    if (hex) {
      const n = parseInt(hex[1]!, 16);
      return { r: n >> 16, g: (n >> 8) & 255, b: n & 255, a: 1 };
    }
    const rgb =
      /^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,/\s]+([\d.]+))?\s*\)$/.exec(
        text,
      );
    if (rgb) {
      return {
        r: +rgb[1]!,
        g: +rgb[2]!,
        b: +rgb[3]!,
        a: rgb[4] === undefined ? 1 : +rgb[4],
      };
    }
    throw new Error(`cannot read the colour "${value}"`);
  };
  const over = (top: Rgba, under: Rgba): Rgba => ({
    r: top.r * top.a + under.r * (1 - top.a),
    g: top.g * top.a + under.g * (1 - top.a),
    b: top.b * top.a + under.b * (1 - top.a),
    a: 1,
  });
  const luminance = (c: Rgba): number => {
    const lin = (v: number): number => {
      const s = v / 255;
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
  };
  const ratio = (a: Rgba, b: Rgba): number => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi! + 0.05) / (lo! + 0.05);
  };
  const declared = (el: HTMLElement, property: string): string => {
    const sheet = (document.getElementById('page') as HTMLStyleElement).sheet!;
    for (const name of Array.from(el.classList)) {
      const rule = Array.from(sheet.cssRules).find(
        (r) => (r as CSSStyleRule).selectorText === `.${name}`,
      ) as CSSStyleRule | undefined;
      const value = rule?.style.getPropertyValue(property);
      if (value) {
        return value;
      }
    }
    return '';
  };
  const readable = (
    el: HTMLElement,
    theme: 'light' | 'dark',
  ): { ratio: number; text: string; behind: string } => {
    const chain: HTMLElement[] = [];
    for (
      let n: HTMLElement | null = el;
      n && n !== document.body;
      n = n.parentElement
    ) {
      chain.unshift(n);
    }
    let behind = colourOf(themeVar('bg'), theme);
    for (const n of chain) {
      const fill = colourOf(
        declared(n, 'background-color') || 'transparent',
        theme,
      );
      if (fill.a > 0) {
        behind = over(fill, behind);
      }
    }
    const text = over(colourOf(declared(el, 'color'), theme), behind);
    const show = (c: Rgba): string =>
      `rgb(${Math.round(c.r)},${Math.round(c.g)},${Math.round(c.b)})`;
    return {
      ratio: ratio(text, behind),
      text: show(text),
      behind: show(behind),
    };
  };

  const GROUNDS = ['#ffffff', '#f3f4f6', '#faf6ec', '#0f172a', '#111111'];
  const ALPHAS = ['30', '40', '45', '75'];

  const matrixPage = (ground: string) => {
    const lightGround = ['#ffffff', '#f3f4f6', '#faf6ec'].includes(ground);
    const pageInk = lightGround ? '#111111' : '#e2e8f0';
    const dialog = lightGround
      ? { bg: '#ffffff', ink: '#111111' }
      : { bg: '#1e293b', ink: '#ffffff' };
    const css = [
      `body { background: ${ground}; color: ${pageInk}; }`,
      ...ALPHAS.map(
        (a) =>
          `.v${a} { background: rgba(0,0,0,.${a}); } .o${a} { background: rgba(0,0,0,.${a}); } .m${a} { background: ${dialog.bg}; color: ${dialog.ink}; }`,
      ),
      `.panel { background: rgba(0,0,0,.3); color: ${pageInk}; }`,
      '.tipL { background: rgba(0,0,0,.75); color: #ffffff; }',
      ...(lightGround
        ? ['.tipD { background: rgba(0,0,0,.3); color: #111111; }']
        : []),
      '.card { background: rgba(30,41,59,.7); color: #e2e8f0; }',
      `.plain { color: ${pageInk}; }`,
    ].join('\n');
    const markup = [
      ...ALPHAS.map(
        (a) =>
          `<div class="v${a}"></div><div class="o${a}"><div class="m${a}">dialog</div></div>`,
      ),
      '<div class="panel">panel</div>',
      '<div class="tipL">tip</div>',
      ...(lightGround ? ['<div class="tipD">tip</div>'] : []),
      '<div class="card">card</div>',
      '<p class="plain">text</p>',
    ].join('');
    return {
      css,
      markup,
      veils: ALPHAS.flatMap((a) => [`.v${a}`, `.o${a}`]),
      texts: [
        ...ALPHAS.map((a) => `.m${a}`),
        '.panel',
        '.tipL',
        ...(lightGround ? ['.tipD'] : []),
        '.card',
        '.plain',
      ],
    };
  };

  it.each(GROUNDS)(
    'over a %s page a veil with nothing on it stays translucent, and every text reads at 4.5:1 or more in both themes',
    (ground) => {
      const { css, markup, veils, texts } = matrixPage(ground);
      page(css, markup);
      run();

      for (const selector of veils) {
        expect(
          declared(
            document.querySelector(selector) as HTMLElement,
            'background-color',
          ),
          `${ground} ${selector}`,
        ).toMatch(/^rgba\(0, 0, 0, 0?\.\d+\)$/);
      }
      for (const theme of ['light', 'dark'] as const) {
        for (const selector of texts) {
          const seen = readable(
            document.querySelector(selector) as HTMLElement,
            theme,
          );
          expect(
            seen.ratio,
            `${ground} ${theme} ${selector}: ${seen.text} on ${seen.behind}`,
          ).toBeGreaterThanOrEqual(4.5);
        }
      }
    },
  );
});
