import { createHash } from 'node:crypto';

import { type DefaultTreeAdapterMap, parse } from 'parse5';
import { describe, expect, it } from 'vitest';

import { pluginFiles } from '../__tests__/plugin-files';
import { buildPluginPage, type BuiltPluginPage } from './plugin-page-html';

type Files = Record<string, string | Buffer>;

function build(
  html: string,
  files: Files = {},
  options: { sites?: string[]; open?: boolean; acts?: boolean } = {},
) {
  return buildPluginPage(
    {
      files: pluginFiles({ 'index.html': html, ...files }),
      page: 'index.html',
      sites: options.sites ?? [],
    },
    { open: options.open ?? true, acts: options.acts ?? true },
  );
}

function built(...args: Parameters<typeof build>): BuiltPluginPage {
  const page = build(...args);
  if (!page.ok) {
    throw new Error(page.error);
  }
  return page;
}

function refusal(...args: Parameters<typeof build>): string {
  const page = build(...args);
  if (page.ok) {
    throw new Error(`built: ${page.html}`);
  }
  return page.error;
}

/** Each script of the document as a browser reads it, in order. */
function scriptsOf(html: string): string[] {
  const visit = (node: DefaultTreeAdapterMap['parentNode']): string[] =>
    node.childNodes.flatMap((child) =>
      'tagName' in child
        ? child.tagName === 'script'
          ? [
              child.childNodes
                .map((t) => ('value' in t ? t.value : ''))
                .join(''),
            ]
          : visit(child)
        : [],
    );
  return visit(parse(html));
}

const authored = (html: string): string[] => scriptsOf(html).slice(1, -1);

function directive(csp: string, name: string): string[] {
  const found = csp
    .split('; ')
    .map((part) => part.split(' '))
    .find(([key]) => key === name);
  return found?.slice(1) ?? [];
}

const hashOf = (text: string): string =>
  `'sha256-${createHash('sha256').update(text).digest('base64')}'`;

describe('buildPluginPage: the scripts that may run', () => {
  it('allows every script of the folder and of the page by its hash, Geniro’s own first, and nothing else', () => {
    const { html, csp } = built(
      '<head><script src="js/app.js"></script></head><body><script>inline("</b>")</script>',
      { 'js/app.js': 'var a = 1 < 2 && "é";\r\nrun(a);\u0000' },
    );

    const scripts = scriptsOf(html);
    expect(scripts).toHaveLength(4);
    expect(scripts[0]).toContain("'geniro'");
    expect(authored(html)).toEqual([
      'var a = 1 < 2 && "é";\nrun(a);\uFFFD',
      'inline("</b>")',
    ]);
    expect(directive(csp, 'script-src').sort()).toEqual(
      scripts.map(hashOf).sort(),
    );
  });

  it('keeps a script that holds a closing tag whole, so nothing after it becomes markup', () => {
    const { html, csp } = built('<script src="app.js"></script><p>after</p>', {
      'app.js': 'x = "</script><img src=x onerror=evil()><!--<script>";',
    });

    const [app, ...more] = authored(html);
    expect(more).toEqual([]);
    expect(app).toContain('onerror=evil()');
    expect((new Function('var x;' + app + 'return x;') as () => string)()).toBe(
      '</script><img src=x onerror=evil()><!--<script>',
    );
    expect(directive(csp, 'script-src')).toContain(hashOf(app!));
  });

  it('puts deferred scripts at the end of the body in their order, where the page stands ready for them', () => {
    const { html } = built(
      '<script defer src="1.js"></script><script src="2.js" defer></script><script>now()</script><p>text</p>',
      { '1.js': 'one()', '2.js': 'two()' },
    );

    expect(authored(html)).toEqual(['now()', 'one()', 'two()']);
    expect(html.indexOf('one()')).toBeGreaterThan(html.indexOf('text'));
  });

  it.each([
    ['<script src="gone.js"></script>', '<script src="gone.js">: no such file'],
    ['<script src="../app.js"></script>', 'out of the plugin'],
    ['<script src="/etc/passwd"></script>', 'out of the plugin'],
    ['<script src="..%2f..%2fapp.js"></script>', 'out of the plugin'],
    ['<script src="https://a.example.com/x.js"></script>', 'never an address'],
    ['<script src="//a.example.com/x.js"></script>', 'never an address'],
    ['<script src="data:text/javascript,x"></script>', 'never an address'],
    [
      '<link rel="stylesheet" href="https://a.example.com/x.css">',
      'never an address',
    ],
    ['<style>@import "https://a.example.com/x.css";</style>', '@import'],
    ['<img src="x.png" onerror="go()">', '<img onerror="…">'],
    ['<button onclick="go()">x</button>', '<button onclick="…">'],
    ['<body onload="go()">', '<body onload="…">'],
    ['<a href="javascript:go()">x</a>', 'javascript:'],
    ['<a href=" java&#10;script:go()">x</a>', 'javascript:'],
    ['<svg><a xlink:href="javascript:go()">x</a></svg>', 'javascript:'],
    ['<form><button formaction="javascript:go()">x</form>', 'javascript:'],
    ['<template><b onclick="go()">x</b></template>', '<b onclick="…">'],
  ])('refuses %s, naming the file and the element', (html, reason) => {
    const error = refusal(html, {}, { sites: ['a.example.com'] });

    expect(error).toMatch(/^index\.html: /);
    expect(error).toContain(reason);
  });

  it.each([
    ["import { draw } from './draw.js';", "import { draw } from './draw.js'"],
    ["import './draw.js'", "import './draw.js'"],
    ["export * from './draw.js'", "export * from './draw.js'"],
    ["import { h } from 'preact'", "import { h } from 'preact'"],
    [
      "import x from 'https://a.example.com/x.js'",
      "import x from 'https://a.example.com/x.js'",
    ],
    ["go = () => import('./draw.js')", "import('./draw.js')"],
    [
      "import('https://a.example.com/x.js')",
      "import('https://a.example.com/x.js')",
    ],
  ])('refuses the import in %s, in a file and in the page', (script, named) => {
    const files = { 'js/app.js': script, 'js/draw.js': 'draw()' };

    for (const type of [' type="module"', '']) {
      expect(refusal(`<script src="js/app.js"${type}></script>`, files)).toBe(
        `js/app.js: ${named}: a script cannot import; bundle it into one file`,
      );
      expect(refusal(`<script${type}>${script}</script>`, files)).toBe(
        `index.html: ${named}: a script cannot import; bundle it into one file`,
      );
    }
  });

  it.each([
    "const t = \"import './no.js'\"; // import './no.js'",
    "if (isNode) { await import('module'); }",
    'here = import.meta.url;',
    'this is ( not a script',
  ])('leaves a script that imports nothing of the page alone: %s', (script) => {
    const { html } = built('<script type="module" src="app.js"></script>', {
      'app.js': script,
    });

    expect(authored(html)).toEqual([script]);
  });

  it.each([
    'const load = async (worker) => (await import(/* webpackIgnore: true */ worker.src)).handler;',
    "const name = './draw.js'; import(name);",
  ])(
    'takes an import whose address only the running page knows, as a bundled library holds one it never reaches: %s',
    (script) => {
      const files = { 'app.js': script, 'draw.js': 'draw()' };
      const { html } = built('<script src="app.js"></script>', files);

      expect(authored(html)).toEqual([script]);
    },
  );

  it('drops what would lead the page or its files elsewhere: base, a refresh, a preconnect', () => {
    const { html } = built(
      '<base href="https://evil.example"><meta http-equiv="REFRESH" content="0;url=https://evil.example"><link rel="preconnect" href="https://evil.example"><link rel="dns-prefetch" href="//evil.example"><meta charset="utf-8"><p>kept</p>',
    );

    expect(html).not.toContain('evil.example');
    expect(html).toContain('kept');
  });
});

describe('buildPluginPage: what the page may reach', () => {
  const SITES = ['api.github.com', 'http://plain.example.com:8080'];

  it('opens it to exactly the sites named, for data, pictures, sound and fonts', () => {
    const { csp } = built('<p>x</p>', {}, { sites: SITES });

    expect(directive(csp, 'connect-src')).toEqual([
      'https://api.github.com',
      'wss://api.github.com',
      'http://plain.example.com:8080',
      'ws://plain.example.com:8080',
    ]);
    for (const name of ['img-src', 'media-src', 'font-src']) {
      expect(directive(csp, name)).toEqual([
        'data:',
        'https://api.github.com',
        'http://plain.example.com:8080',
      ]);
    }
  });

  it.each([
    ['shut, whatever sites it names', { sites: SITES, open: false }],
    ['open with no site named', { sites: [], open: true }],
  ])('leaves it no network at all when %s', (_what, options) => {
    const { csp } = built('<p>x</p>', {}, options);

    expect(directive(csp, 'connect-src')).toEqual(["'none'"]);
    for (const name of ['img-src', 'media-src', 'font-src']) {
      expect(directive(csp, name)).toEqual(['data:']);
    }
  });

  it.each([true, false])(
    'never lets a site give it code, a frame, a base or a form target (open: %s)',
    (open) => {
      const { csp } = built('<p>x</p>', {}, { sites: SITES, open });

      expect(directive(csp, 'default-src')).toEqual(["'none'"]);
      expect(directive(csp, 'base-uri')).toEqual(["'none'"]);
      expect(directive(csp, 'form-action')).toEqual(["'none'"]);
      expect(directive(csp, 'style-src')).toEqual(["'unsafe-inline'"]);
      expect(csp).not.toMatch(/frame-src|child-src|worker-src|object-src/);
      for (const source of directive(csp, 'script-src')) {
        expect(source).toMatch(/^'sha256-[A-Za-z0-9+/]{43}='$/);
      }
    },
  );

  it('takes a picture, a font and a background from a named site, and refuses each from another', () => {
    const page =
      '<img src="https://cdn.example.org/a.png"><img srcset="https://cdn.example.org/a.png 1x"><p style="background:url(https://cdn.example.org/b.png)"></p><link rel="stylesheet" href="s.css">';
    const files = {
      's.css':
        '@font-face { src: url("https://cdn.example.org/f.woff2") } /* url(https://evil.example) */',
    };

    expect(built(page, files, { sites: ['*.example.org'] }).html).toContain(
      '<img src="https://cdn.example.org/a.png">',
    );
    for (const markup of [
      '<img src="https://cdn.example.org/a.png">',
      '<img srcset="https://cdn.example.org/a.png 1x">',
      '<p style="background:url(https://cdn.example.org/b.png)"></p>',
      '<video poster="https://cdn.example.org/a.png"></video>',
    ]) {
      expect(refusal(markup, {}, { sites: ['other.example.org'] })).toContain(
        'cdn.example.org is not in `sites`',
      );
    }
    expect(refusal('<link rel="stylesheet" href="s.css">', files)).toMatch(
      /^s\.css: .*cdn\.example\.org is not in `sites`$/,
    );
  });
});

describe('buildPluginPage: the folder’s own files', () => {
  it('writes styles, pictures and media into the one document, each path read from the file that names it', () => {
    const { html } = built(
      '<link rel="stylesheet" href="css/s.css" media="print"><img src="img/a%20b.png?v=2"><video src="v.mp4"></video>',
      {
        'css/s.css':
          '.a { background: url(../img/c.svg) } .b { background: url("d.png") }',
        'css/d.png': 'D',
        'img/c.svg': '<svg/>',
        'img/a b.png': 'AB',
        'v.mp4': 'V',
      },
    );
    const data = (type: string, text: string): string =>
      `data:${type};base64,${Buffer.from(text).toString('base64')}`;

    expect(html).toContain(`url("${data('image/svg+xml', '<svg/>')}")`);
    expect(html).toContain(`url("${data('image/png', 'D')}")`);
    expect(html).toContain(`<img src="${data('image/png', 'AB')}">`);
    expect(html).toContain(`src="${data('video/mp4', 'V')}"`);
    expect(html).toContain('<style media="print">');
    expect(html).not.toContain('<link');
  });

  it.each([
    ['url(  c.svg\n)', 'url("DATA")'],
    ["url( 'c.svg' )", 'url("DATA" )'],
    ['URL("c.svg")', 'url("DATA")'],
    [
      "'it\\'s url(gone.png)' url(c.svg)",
      "'it\\'s url(gone.png)' url(\"DATA\")",
    ],
    [
      "/* it's url(gone.png) */ url(c.svg)",
      '/* it\'s url(gone.png) */ url("DATA")',
    ],
    ['url(c.svg', 'url(c.svg'],
    ['"url(c.svg)', '"url(c.svg)'],
  ])('reads the style value %j as a browser does', (value, written) => {
    const data = `data:image/svg+xml;base64,${Buffer.from('<svg/>').toString('base64')}`;
    const page = built('<link rel="stylesheet" href="s.css">', {
      's.css': `a{background:${value}`,
      'c.svg': '<svg/>',
    });

    expect(page.html).toContain(
      `<style>a{background:${written.replace('DATA', data)}</style>`,
    );
  });

  it.each([
    ['spaces in an unclosed url(', `url(${' '.repeat(200_000)}`],
    ['unclosed url(', 'url('.repeat(200_000)],
    ['unclosed url("', 'url("a\n'.repeat(200_000)],
    ['escaped quotes', '\\"'.repeat(200_000)],
    ['comment openings', '/*'.repeat(200_000)],
  ])('reads a stylesheet of %s in one pass', { timeout: 5_000 }, (_, css) => {
    expect(build(`<style>${css}</style>`).ok).toBe(true);
  });

  it('refuses elements nested past what a browser draws, and builds a page at that depth', () => {
    const nested = (depth: number): string => '<div>'.repeat(depth);

    expect(refusal(nested(200_000))).toBe(
      'index.html: <div>: nested deeper than 512 elements',
    );
    expect(refusal(nested(511))).toContain('nested deeper');
    expect(build(`${nested(510)}deep`).ok).toBe(true);
  });

  it('keeps a stylesheet that holds a closing tag inside its element', () => {
    const { html } = built('<link rel="stylesheet" href="s.css">', {
      's.css': 'a::after { content: "</style><script>evil()</script>" }',
    });

    expect(authored(html)).toEqual([]);
  });

  it('names a missing file by the file that asks for it, and a missing page itself', () => {
    expect(refusal('<img src="gone.png">')).toBe(
      'index.html: <img src="gone.png">: no such file',
    );
    expect(
      refusal('<link rel="stylesheet" href="s.css">', {
        's.css': 'a { background: url(gone.png) }',
      }),
    ).toBe('s.css: url(gone.png): no such file');
    expect(
      buildPluginPage(
        { files: pluginFiles({}), page: 'index.html', sites: [] },
        { open: false, acts: false },
      ),
    ).toMatchObject({
      ok: false,
      error: expect.stringContaining('no such file') as string,
    });
  });
});
