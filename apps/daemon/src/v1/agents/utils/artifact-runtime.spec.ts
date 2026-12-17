// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  type ArtifactKind,
  MAX_ARTIFACT_ANSWER_NAME_LENGTH,
  MAX_ARTIFACT_ANSWERS_BYTES,
} from '../chat.types';
import {
  ARTIFACT_ANSWER_EVENT,
  ARTIFACT_ANSWERS_EVENT,
  ARTIFACT_KIT_STYLE,
  ARTIFACT_LAYER_ORDER,
  ARTIFACT_TABLE_STYLE,
  ARTIFACT_TAILWIND_THEME,
  ARTIFACT_THEME_EVENT,
  ARTIFACT_TOKEN_NAMES,
  artifactRuntimeScript,
  themeVar,
  withArtifactRuntime,
} from './artifact-runtime';

const RUNTIME_MARK = 'data-geniro="runtime"';

describe('withArtifactRuntime', () => {
  it('tells the runtime whether the page takes the house style, from its kind', () => {
    const runtimeOf = (kind: ArtifactKind | null): string =>
      withArtifactRuntime('<head></head>', kind);
    expect(runtimeOf(null)).toContain(artifactRuntimeScript(null));
    expect(runtimeOf('report')).toContain(artifactRuntimeScript('report'));
    expect(runtimeOf('prototype')).toContain(
      artifactRuntimeScript('prototype'),
    );
    expect(artifactRuntimeScript('prototype')).not.toBe(
      artifactRuntimeScript(null),
    );
  });

  it('puts the runtime right after <head>, attributes and all, ahead of the page’s own script', () => {
    const html =
      '<!doctype html><html><head lang="en"><title>t</title><script src="https://cdnjs.cloudflare.com/x.js"></script></head><body><script>geniro.chart("#a", {})</script></body></html>';
    const out = withArtifactRuntime(html);

    expect(out).toContain('<head lang="en"><style data-geniro="kit">');
    expect(out.indexOf(RUNTIME_MARK)).toBeLessThan(out.indexOf('<title>'));
    expect(out.indexOf(RUNTIME_MARK)).toBeLessThan(out.indexOf('cdnjs'));
  });

  it.each([
    ['a bare doctype', '<!DOCTYPE html>\n<p>x</p>'],
    ['a doctype a comment precedes', '<!-- plan -->\n<!DOCTYPE html><p>x</p>'],
  ])(
    'goes after %s rather than before it, which would mean quirks mode',
    (_, html) => {
      const out = withArtifactRuntime(html);
      expect(out.indexOf(RUNTIME_MARK)).toBeGreaterThan(
        out.indexOf('<!DOCTYPE html>'),
      );
    },
  );

  it('leads a bare fragment, which is what a model usually sends', () => {
    const out = withArtifactRuntime(
      '<h1>Plan</h1><script>geniro.chart("#a", {})</script>',
    );
    expect(out.indexOf(RUNTIME_MARK)).toBeLessThan(out.indexOf('<h1>'));
  });

  it('does not splice into a script that merely CONTAINS the text <head>', () => {
    // A fragment with no head of its own can still carry the tag's text in a
    // string literal; splicing there would cut that script in two.
    const html = '<script>var t = "<head>";</script><p>x</p>';
    const out = withArtifactRuntime(html);
    expect(out).toContain('var t = "<head>";');
    expect(out.indexOf(RUNTIME_MARK)).toBeLessThan(out.indexOf('var t'));
  });

  it('does not splice into a COMMENT that mentions <head> before the real one', () => {
    // A runtime spliced inside `<!-- … -->` is commented out, and the page's
    // first `geniro.chart` call throws.
    const html =
      '<!doctype html><!-- layout: <head> then <body> --><html><head><title>t</title></head><body><script>geniro.chart("#a", {})</script></body></html>';
    const out = withArtifactRuntime(html);
    const parsed = new DOMParser().parseFromString(out, 'text/html');
    expect(
      parsed.querySelector('script[data-geniro="runtime"]'),
    ).not.toBeNull();
  });

  it('does not splice into a STYLESHEET that mentions <head> before the real one', () => {
    const html =
      '<style>/* <head> */ p { color: red }</style><head></head><p>x</p>';
    const out = withArtifactRuntime(html);
    expect(out).toContain('/* <head> */ p { color: red }');
    expect(out.indexOf(RUNTIME_MARK)).toBeLessThan(out.indexOf('<style>/*'));
  });

  it('still splices after <head> when a CLOSED comment comes first', () => {
    // A leading comment is not a hazard once it ends; only a <head> inside an
    // open one is.
    const out = withArtifactRuntime(
      '<!-- plan --><!DOCTYPE html><html><head><title>t</title></head></html>',
    );
    expect(out.indexOf(RUNTIME_MARK)).toBeGreaterThan(out.indexOf('<head>'));
  });

  it('does not read <header> as a head tag', () => {
    const out = withArtifactRuntime('<header>x</header>');
    expect(out.indexOf(RUNTIME_MARK)).toBeLessThan(out.indexOf('<header>'));
  });
});

describe('the component kit', () => {
  it('has ZERO specificity, so every rule the page writes wins', () => {
    // A kit rule outside `:where()` would beat the page's own class rule of
    // equal specificity whenever it came later in the document.
    const rules = ARTIFACT_KIT_STYLE.split('\n').filter((line) => line.trim());
    expect(rules.length).toBeGreaterThan(10);
    for (const rule of rules) {
      expect(rule, rule).toMatch(/^:where\([^{]*\) \{/);
    }
  });

  it('gives every token it reads a fallback, so a hostless page still reads', () => {
    for (const css of [ARTIFACT_KIT_STYLE, ARTIFACT_TAILWIND_THEME]) {
      expect(css).not.toMatch(/var\(--geniro-[a-z0-9-]+\)/);
      expect(css).not.toContain('undefined');
    }
  });

  it('sits in a layer ABOVE Tailwind’s reset and BELOW its utilities', () => {
    // Unlayered, the kit outranks every Tailwind utility: `class="g-card p-2"`
    // would keep the kit's 16px.
    const out = withArtifactRuntime('<head></head>');
    const kit = /<style data-geniro="kit">([\s\S]*?)<\/style>/.exec(out)![1]!;
    expect(kit.startsWith(ARTIFACT_LAYER_ORDER)).toBe(true);
    expect(ARTIFACT_LAYER_ORDER).toMatch(
      /base, geniro-base, geniro, components, utilities/,
    );
    expect(kit).toContain(`@layer geniro {\n${ARTIFACT_KIT_STYLE}\n}`);
  });

  it('sets g-mono in the app’s monospace, like code', () => {
    expect(ARTIFACT_KIT_STYLE).toContain(
      ':where(code, kbd, pre:not(.mermaid), .g-mono) { font-family: var(--geniro-font-mono, ',
    );
  });

  it('holds only the edge margins inside its boxes against the page, nothing else', () => {
    // A page's `h3 { margin: 24px 0 8px }` otherwise pushed a step's heading
    // a line below its number; every other kit value stays the page's to beat.
    const important = ARTIFACT_KIT_STYLE.split('\n').filter((line) =>
      line.includes('!important'),
    );
    expect(important).toEqual([
      ':where(.g-card, .g-callout, .g-step-body, .g-disclosure-body) > :where(:first-child) { margin-top: 0 !important; }',
      ':where(.g-card, .g-callout, .g-step-body, .g-disclosure-body) > :where(:last-child) { margin-bottom: 0 !important; }',
    ]);
  });

  it('falls back to exactly the light theme’s value of the token each name maps to', () => {
    // A TWIN of the renderer's THEME_TOKENS and of light.css: a token renamed
    // or recoloured there would otherwise leave a hostless page on stale values.
    const ui = join(__dirname, '../../../../../ui/src/renderer');
    const mapping = readFileSync(join(ui, 'chats/artifact-theme.ts'), 'utf8');
    const light = readFileSync(join(ui, 'styles/themes/light.css'), 'utf8');
    const pairs = [
      ...mapping.matchAll(/'--geniro-([a-z0-9-]+)': '(--[a-z0-9-]+)'/g),
    ];
    expect(pairs).toHaveLength(ARTIFACT_TOKEN_NAMES.length);
    for (const [, name, source] of pairs) {
      const declared = new RegExp(`^\\s*${source}:\\s*([^;]+);`, 'm').exec(
        light,
      );
      expect(declared, `${source} not in light.css`).not.toBeNull();
      const value = declared![1]!.replace(/\s+/g, ' ').trim();
      expect(themeVar(name!)).toBe(`var(--geniro-${name}, ${value})`);
    }
  });

  it('maps the tokens onto Tailwind utilities', () => {
    expect(ARTIFACT_TAILWIND_THEME).toContain(
      '--color-surface: var(--geniro-surface,',
    );
    expect(ARTIFACT_TAILWIND_THEME).toContain(
      '--color-chart-3: var(--geniro-chart-3,',
    );
  });
});

/**
 * The runtime, RUN rather than read: each test executes the exact script a
 * page carries against libraries stubbed on `window`.
 */
describe('the page runtime', () => {
  type Win = Window & Record<string, unknown>;
  const win = window as unknown as Win;
  const GLOBALS = [
    'geniro',
    'echarts',
    'Chart',
    'mermaid',
    'lucide',
    'hljs',
    'ResizeObserver',
  ];

  const run = (kind: ArtifactKind | null = null): void => {
    (new Function(artifactRuntimeScript(kind)) as () => void)();
  };
  const flush = (): Promise<void> =>
    new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  const geniro = (): {
    token: (name: string) => string;
    palette: () => string[];
    chart: (target: unknown, option?: unknown) => unknown;
    onTheme: (cb: (theme: { fg: string }) => void) => void;
  } => win.geniro as never;
  const retheme = (): void => {
    window.dispatchEvent(new Event(ARTIFACT_THEME_EVENT));
  };

  let listeners: [string, EventListenerOrEventListenerObject][];
  let documentListeners: [
    string,
    EventListenerOrEventListenerObject,
    boolean,
  ][];
  // A runtime watches the document for as long as it lives, so each one is
  // disconnected with its test, or it acts on the next test's page.
  let observers: MutationObserver[];
  const RealMutationObserver = window.MutationObserver;
  beforeEach(() => {
    listeners = [];
    documentListeners = [];
    observers = [];
    vi.stubGlobal(
      'MutationObserver',
      class extends RealMutationObserver {
        constructor(callback: MutationCallback) {
          super(callback);
          observers.push(this);
        }
      },
    );
    const add = window.addEventListener.bind(window);
    vi.spyOn(window, 'addEventListener').mockImplementation(
      (type: string, handler: EventListenerOrEventListenerObject) => {
        listeners.push([type, handler]);
        add(type, handler);
      },
    );
    const addToDocument = document.addEventListener.bind(document);
    vi.spyOn(document, 'addEventListener').mockImplementation(((
      type: string,
      handler: EventListenerOrEventListenerObject,
      capture?: boolean,
    ) => {
      documentListeners.push([type, handler, capture === true]);
      addToDocument(type, handler, capture);
    }) as typeof document.addEventListener);
  });

  afterEach(async () => {
    // The runtime's DOMContentLoaded work is queued on a timer; drained here so
    // it cannot fire inside the next test against that test's stubs.
    await flush();
    for (const observer of observers) {
      observer.disconnect();
    }
    await flush();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    for (const [type, handler] of listeners) {
      window.removeEventListener(type, handler);
    }
    for (const [type, handler, capture] of documentListeners) {
      document.removeEventListener(type, handler, capture);
    }
    for (const name of GLOBALS) {
      Reflect.deleteProperty(win, name);
    }
    document.documentElement.removeAttribute('style');
    document.body.innerHTML = '';
  });

  it('reads a token the host sent, and the light value when none was sent', () => {
    run();
    expect(geniro().token('fg')).toBe('#171717');
    document.documentElement.style.setProperty('--geniro-fg', 'sentinel-fg');
    expect(geniro().token('fg')).toBe('sentinel-fg');
    expect(geniro().token('--geniro-fg')).toBe('sentinel-fg');
  });

  it('reads a multi-line token as one line, the way the fallback is written', () => {
    // The host sends a font stack with its stylesheet's line breaks; read
    // verbatim it would never equal the same theme read again.
    run();
    document.documentElement.style.setProperty(
      '--geniro-font',
      'ui-sans-serif,\n    system-ui',
    );
    expect(geniro().token('font')).toBe('ui-sans-serif, system-ui');
  });

  it('does not replace a `geniro` the page defined for itself', () => {
    win.geniro = { mine: true };
    run();
    expect(win.geniro).toEqual({ mine: true });
  });

  describe('wide tables', () => {
    let sized: ((entries: { target: Element }[]) => void)[];

    beforeEach(() => {
      sized = [];
      // A frame is a timer here, so `flush` runs what the runtime scheduled.
      vi.stubGlobal('requestAnimationFrame', (work: FrameRequestCallback) => {
        setTimeout(() => work(0), 0);
        return 0;
      });
      win.ResizeObserver = class {
        constructor(callback: (entries: { target: Element }[]) => void) {
          sized.push(callback);
        }
        observe(): void {}
      };
    });

    // jsdom lays nothing out, so each box's width is the one given here.
    const lay = (selector: string, width: number): void => {
      const element = document.querySelector(selector)!;
      for (const property of ['offsetWidth', 'clientWidth']) {
        Object.defineProperty(element, property, {
          configurable: true,
          get: () => width,
        });
      }
    };
    const marked = (selector: string): [boolean, string] => {
      const table = document.querySelector<HTMLElement>(selector)!;
      return [
        table.hasAttribute('data-geniro-wide'),
        table.style.getPropertyValue('--geniro-table-room'),
      ];
    };
    const CARD =
      '<div id="card" style="padding-left: 24px; padding-right: 24px"><table id="wide"></table><table id="narrow"></table></div>';

    it('marks only the table that does not fit the narrowest box around it, with the width it may take', async () => {
      document.body.innerHTML = CARD;
      lay('#card', 342);
      lay('#wide', 420);
      lay('#narrow', 140);
      run();
      await flush();

      expect(marked('#wide')).toEqual([true, '294px']);
      expect(marked('#narrow')).toEqual([false, '']);
    });

    // How much a table takes of a row: what it is held at, else its own width.
    const taking = (selector: string): number => {
      const table = document.querySelector<HTMLElement>(selector)!;
      const room = table.style.getPropertyValue('--geniro-table-room');
      return room === '' ? table.offsetWidth : parseFloat(room);
    };
    const runsOver = (selector: string, content: () => number): void => {
      const element = document.querySelector(selector)!;
      Object.defineProperty(element, 'scrollWidth', {
        configurable: true,
        get: () => Math.max(element.clientWidth, content()),
      });
    };
    const BOX = 'style="padding-left: 0; padding-right: 0"';

    it('takes off a table only what the row around its stretched box runs over by', async () => {
      document.body.innerHTML = `<div id="row" ${BOX}><div id="card" ${BOX}><table id="wide"></table></div></div>`;
      lay('#row', 358);
      lay('#card', 616);
      lay('#wide', 616);
      runsOver('#row', () => 80 + taking('#wide'));
      run();
      await flush();

      expect(marked('#wide')).toEqual([true, '278px']);
    });

    it('leaves a table alone when a neighbour runs the box over by itself', async () => {
      document.body.innerHTML = `<div id="card" ${BOX}><pre></pre><table id="fits"></table></div>`;
      lay('#card', 342);
      lay('#fits', 300);
      runsOver('#card', () => 500);
      run();
      await flush();

      expect(marked('#fits')).toEqual([false, '']);
    });

    it('holds a table that shares a full row no narrower than a strip', async () => {
      document.body.innerHTML = `<div id="row" ${BOX}><table id="first"></table><table id="second"></table></div>`;
      lay('#row', 358);
      lay('#first', 400);
      lay('#second', 400);
      runsOver('#row', () => taking('#first') + 16 + taking('#second'));
      run();
      await flush();

      expect(marked('#first')).toEqual([true, '160px']);
      expect(marked('#second')).toEqual([true, '182px']);
    });

    it('styles nothing but the table it marked, so the boxes around a table keep their widths', () => {
      for (const rule of ARTIFACT_TABLE_STYLE.split('\n')) {
        expect(rule).toMatch(/^table\[data-geniro-wide\] \{/);
      }
    });

    it('leaves a table that a box around it already scrolls, a hidden one and a nested one', async () => {
      document.body.innerHTML =
        '<div id="scroller" style="overflow-x: auto"><table id="wrapped"></table></div>' +
        '<div id="card"><table id="hidden"></table><table id="outer"><tbody><tr><td><table id="inner"></table></td></tr></tbody></table></div>';
      lay('#scroller', 300);
      lay('#wrapped', 420);
      lay('#card', 300);
      lay('#hidden', 0);
      lay('#outer', 200);
      lay('#inner', 420);
      run();
      await flush();

      expect(marked('#wrapped')[0]).toBe(false);
      expect(marked('#hidden')[0]).toBe(false);
      expect(marked('#inner')[0]).toBe(false);
    });

    it('marks a table that is filled in later, and one that grows past its box as it is shown', async () => {
      document.body.innerHTML =
        '<div id="card"><table id="shown"></table></div>';
      lay('#card', 300);
      lay('#shown', 0);
      run();
      await flush();
      expect(marked('#shown')[0]).toBe(false);

      lay('#shown', 420);
      sized[0]!([{ target: document.querySelector('#shown')! }]);
      document
        .querySelector('#card')!
        .insertAdjacentHTML('beforeend', '<table id="late"></table>');
      lay('#late', 500);
      await flush();
      await flush();

      expect(marked('#shown')[0]).toBe(true);
      expect(marked('#late')[0]).toBe(true);
    });

    it('measures every table afresh when the page changes width, and not when only its height does', async () => {
      document.body.innerHTML = CARD;
      lay('#card', 342);
      lay('#wide', 420);
      lay('#narrow', 140);
      let width = 342;
      Object.defineProperty(document.documentElement, 'clientWidth', {
        configurable: true,
        get: () => width,
      });
      run();
      await flush();

      lay('#card', 1000);
      window.dispatchEvent(new Event('resize'));
      expect(marked('#wide')[0]).toBe(true);

      width = 1000;
      window.dispatchEvent(new Event('resize'));
      expect(marked('#wide')).toEqual([false, '']);
      Reflect.deleteProperty(document.documentElement, 'clientWidth');
    });

    it('leaves a prototype’s tables as they are', async () => {
      document.body.innerHTML = CARD;
      lay('#card', 342);
      lay('#wide', 420);
      lay('#narrow', 140);
      run('prototype');
      await flush();

      expect(marked('#wide')).toEqual([false, '']);
    });
  });

  describe('unbroken runs', () => {
    const PAGE = 360;
    const LONG = 'synthetic/path/with/no/space/in/it';

    beforeEach(() => {
      vi.stubGlobal('requestAnimationFrame', (work: FrameRequestCallback) => {
        setTimeout(() => work(0), 0);
        return 0;
      });
      Object.defineProperty(document.documentElement, 'clientWidth', {
        configurable: true,
        get: () => PAGE,
      });
    });

    afterEach(() => {
      Reflect.deleteProperty(document.documentElement, 'clientWidth');
      Reflect.deleteProperty(document.documentElement, 'scrollWidth');
    });

    // jsdom lays nothing out: the page runs over by what `over` says.
    const overrunsBy = (over: () => number): void => {
      Object.defineProperty(document.documentElement, 'scrollWidth', {
        configurable: true,
        get: () => PAGE + over(),
      });
    };
    const broken = (selector: string): boolean =>
      document.querySelector(selector)!.hasAttribute('data-geniro-break');

    it('breaks the text holding the longest run while the page runs over, and stops once it fits', async () => {
      document.body.innerHTML = `<p id="short">${LONG.slice(0, 20)}</p><p id="long">${LONG}</p>`;
      overrunsBy(() => (broken('#long') ? 0 : 200));
      run();
      await flush();

      expect([broken('#long'), broken('#short')]).toEqual([true, false]);
    });

    it('leaves a page that fits as it is', async () => {
      document.body.innerHTML = `<p id="long">${LONG}</p>`;
      overrunsBy(() => 0);
      run();
      await flush();

      expect(broken('#long')).toBe(false);
    });

    it.each([
      [
        'a line the page keeps whole',
        `<p id="text" style="white-space: nowrap">${LONG}</p>`,
      ],
      [
        'a box that scrolls',
        `<div style="overflow-x: auto"><p id="text">${LONG}</p></div>`,
      ],
      [
        'a table',
        `<table><tbody><tr><td id="text">${LONG}</td></tr></tbody></table>`,
      ],
      [
        'text with a space to wrap at',
        '<p id="text">short words only here</p>',
      ],
    ])('leaves %s alone', async (_case, html) => {
      document.body.innerHTML = html;
      overrunsBy(() => 200);
      run();
      await flush();

      expect(broken('#text')).toBe(false);
    });

    it('takes its marks back when breaking takes nothing off what runs over', async () => {
      document.body.innerHTML = `<p id="long">${LONG}</p>`;
      overrunsBy(() => 540);
      run();
      await flush();

      expect(broken('#long')).toBe(false);
    });

    it('breaks a run that appears later, and measures afresh when the page changes width', async () => {
      let width = PAGE;
      Object.defineProperty(document.documentElement, 'clientWidth', {
        configurable: true,
        get: () => width,
      });
      let over = 200;
      overrunsBy(() =>
        document.querySelector('#late[data-geniro-break]') === null ? over : 0,
      );
      run();
      await flush();
      document.body.insertAdjacentHTML('beforeend', `<p id="late">${LONG}</p>`);
      await flush();
      await flush();
      expect(broken('#late')).toBe(true);

      width = 1000;
      over = 0;
      document.querySelector('#late')!.removeAttribute('id');
      window.dispatchEvent(new Event('resize'));
      expect(document.querySelector('[data-geniro-break]')).toBeNull();
    });

    it('leaves a prototype’s text as it is', async () => {
      document.body.innerHTML = `<p id="long">${LONG}</p>`;
      overrunsBy(() => 200);
      run('prototype');
      await flush();

      expect(broken('#long')).toBe(false);
    });
  });

  describe('answers', () => {
    interface Answers {
      saveAnswer: (name: string, value: unknown) => boolean;
      answers: () => Record<string, unknown>;
      onAnswers: (cb: (answers: Record<string, unknown>) => void) => void;
    }
    const api = (): Answers => win.geniro as never;
    let announced: Record<string, unknown>[];
    const hear = (event: Event): void => {
      announced.push((event as CustomEvent<Record<string, unknown>>).detail);
    };
    const restore = (
      values: Record<string, unknown>,
      confirmed: Record<string, number> | null = null,
    ): void => {
      window.dispatchEvent(
        new CustomEvent(ARTIFACT_ANSWERS_EVENT, {
          detail: { values, confirmed },
        }),
      );
    };
    const changed = (element: Element | null, type = 'change'): void => {
      element?.dispatchEvent(new Event(type, { bubbles: true }));
    };

    beforeEach(() => {
      announced = [];
      window.addEventListener(ARTIFACT_ANSWER_EVENT, hear);
    });

    it('announces each answer it saves on its own, and forgets one saved as null', () => {
      run();

      expect(api().saveAnswer('call-1', 'agree')).toBe(true);
      expect(api().saveAnswer('note', { why: 'cheaper' })).toBe(true);
      api().saveAnswer('call-1', null);

      expect(announced).toEqual([
        { name: 'call-1', value: 'agree', seq: 1 },
        { name: 'note', value: { why: 'cheaper' }, seq: 2 },
        { name: 'call-1', value: null, seq: 3 },
      ]);
      expect(api().answers()).toEqual({ note: { why: 'cheaper' } });
    });

    it('refuses an answer that is not JSON, or one that takes the answers past their limit, and announces nothing', () => {
      run();
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);

      expect(api().saveAnswer('n', 10n)).toBe(false);
      expect(
        api().saveAnswer('long', 'x'.repeat(MAX_ARTIFACT_ANSWERS_BYTES)),
      ).toBe(false);
      expect(api().saveAnswer('', 'x')).toBe(false);
      expect(
        api().saveAnswer('n'.repeat(MAX_ARTIFACT_ANSWER_NAME_LENGTH + 1), 'x'),
      ).toBe(false);
      expect(api().saveAnswer('__proto__', 'x')).toBe(false);

      expect(announced).toEqual([]);
      expect(api().answers()).toEqual({});
    });

    it('saves a marked control as the user changes it: a radio group by its choice, checkboxes as a list, one checkbox as true or false, a select and a text field by value', () => {
      document.body.innerHTML = `
        <input type="radio" name="c1" value="agree" data-geniro-answer="call-1">
        <input type="radio" name="c1" value="disagree" data-geniro-answer="call-1" id="no">
        <input type="checkbox" value="a" data-geniro-answer="picks" id="pa">
        <input type="checkbox" value="b" data-geniro-answer="picks" id="pb">
        <input type="checkbox" data-geniro-answer="ok" id="ok">
        <select data-geniro-answer="size" id="size"><option value="s">S</option><option value="m">M</option></select>
        <select multiple data-geniro-answer="tags" id="tags"><option value="x">X</option><option value="y">Y</option></select>
        <textarea data-geniro-answer="why" id="why"></textarea>`;
      run();

      const no = document.getElementById('no') as HTMLInputElement;
      no.checked = true;
      changed(no);
      (document.getElementById('pb') as HTMLInputElement).checked = true;
      changed(document.getElementById('pb'));
      (document.getElementById('ok') as HTMLInputElement).checked = true;
      changed(document.getElementById('ok'));
      (document.getElementById('size') as HTMLSelectElement).value = 'm';
      changed(document.getElementById('size'));
      const tags = document.getElementById('tags') as HTMLSelectElement;
      tags.options[1]!.selected = true;
      changed(tags);
      (document.getElementById('why') as HTMLTextAreaElement).value =
        'too slow';
      changed(document.getElementById('why'), 'input');

      expect(api().answers()).toEqual({
        'call-1': 'disagree',
        picks: ['b'],
        ok: true,
        size: 'm',
        tags: ['y'],
        why: 'too slow',
      });
    });

    it('saves a marked button by its value when pressed, and marks it pressed among its group', () => {
      document.body.innerHTML = `
        <button value="agree" data-geniro-answer="row-1" id="yes">Agree</button>
        <button value="disagree" data-geniro-answer="row-1" id="no">Disagree</button>
        <button data-geniro-answer="row-2" id="text">Skip</button>`;
      run();

      (document.getElementById('no') as HTMLButtonElement).click();
      (document.getElementById('text') as HTMLButtonElement).click();

      expect(announced).toEqual([
        { name: 'row-1', value: 'disagree', seq: 1 },
        { name: 'row-2', value: 'Skip', seq: 2 },
      ]);
      expect(document.getElementById('no')!.getAttribute('aria-pressed')).toBe(
        'true',
      );
      expect(document.getElementById('yes')!.getAttribute('aria-pressed')).toBe(
        'false',
      );
    });

    it('saves nothing for a click inside a marked container that is not itself a button', () => {
      document.body.innerHTML = `
        <div data-geniro-answer="row-1"><span>Call 1</span>
          <button value="agree" id="yes">Agree</button></div>`;
      run();

      (document.getElementById('yes') as HTMLButtonElement).click();

      expect(announced).toEqual([]);
    });

    it('lets its own pick give way, once the host confirms it, to a newer one another frame saved', () => {
      document.body.innerHTML = `<input data-geniro-answer="why" id="why">`;
      run();
      restore({});
      api().saveAnswer('why', 'mine');

      restore({ why: 'mine' }, { why: 1 });
      restore({ why: 'theirs' });

      expect((document.getElementById('why') as HTMLInputElement).value).toBe(
        'theirs',
      );
      expect(api().answers()).toEqual({ why: 'theirs' });
    });

    it('keeps a pick the host has not confirmed yet over a set another frame saved', () => {
      document.body.innerHTML = `<input data-geniro-answer="why" id="why">`;
      run();
      restore({});
      api().saveAnswer('why', 'first');
      api().saveAnswer('why', 'second');

      restore({ why: 'first' }, { why: 1 });

      expect(api().answers()).toEqual({ why: 'second' });
    });

    it('keeps a pick made before the kept answers arrive, over them, and does not save it again', () => {
      document.body.innerHTML = `
        <input type="radio" name="c2" value="agree" data-geniro-answer="call-2" id="c2yes">
        <input type="radio" name="c2" value="disagree" data-geniro-answer="call-2">`;
      run();

      api().saveAnswer('call-1', 'disagree');
      api().saveAnswer('note', null);
      restore({ 'call-1': 'agree', 'call-2': 'agree', note: 'old' });

      expect(api().answers()).toEqual({
        'call-1': 'disagree',
        'call-2': 'agree',
      });
      expect(announced).toHaveLength(2);
      expect(
        (document.getElementById('c2yes') as HTMLInputElement).checked,
      ).toBe(true);
    });

    it('restores the kept answers into every kind of marked control and to its listeners, without saving them again', async () => {
      document.body.innerHTML = `
        <input type="radio" name="c1" value="agree" data-geniro-answer="call-1" id="yes">
        <input type="radio" name="c1" value="disagree" data-geniro-answer="call-1">
        <input type="checkbox" value="a" data-geniro-answer="picks" id="pa">
        <input type="checkbox" value="b" data-geniro-answer="picks" id="pb">
        <select multiple data-geniro-answer="tags" id="tags"><option value="x">X</option><option value="y">Y</option></select>
        <button value="later" data-geniro-answer="row-1" id="later">Later</button>
        <input data-geniro-answer="why" id="why">`;
      run();
      const early: Record<string, unknown>[] = [];
      api().onAnswers((answers) => early.push(answers));

      const values = {
        'call-1': 'agree',
        picks: ['b'],
        tags: ['x'],
        'row-1': 'later',
        why: 'fine',
      };
      restore(values);
      const late: Record<string, unknown>[] = [];
      api().onAnswers((answers) => late.push(answers));
      await flush();

      const tags = document.getElementById('tags') as HTMLSelectElement;
      expect((document.getElementById('yes') as HTMLInputElement).checked).toBe(
        true,
      );
      expect((document.getElementById('pa') as HTMLInputElement).checked).toBe(
        false,
      );
      expect((document.getElementById('pb') as HTMLInputElement).checked).toBe(
        true,
      );
      expect([tags.options[0]!.selected, tags.options[1]!.selected]).toEqual([
        true,
        false,
      ]);
      expect(
        document.getElementById('later')!.getAttribute('aria-pressed'),
      ).toBe('true');
      expect((document.getElementById('why') as HTMLInputElement).value).toBe(
        'fine',
      );
      expect(early).toEqual([values]);
      expect(late).toEqual([values]);
      expect(announced).toEqual([]);
    });

    it('fires change on a restored radio group only on the one that became checked, as the browser does', () => {
      document.body.innerHTML = `
        <input type="radio" name="c1" value="agree" data-geniro-answer="call-1" id="yes">
        <input type="radio" name="c1" value="disagree" data-geniro-answer="call-1" id="no">`;
      run();
      const heard: string[] = [];
      document.body.addEventListener('change', (event) => {
        heard.push((event.target as HTMLInputElement).value);
      });

      restore({ 'call-1': 'agree' });

      expect(heard).toEqual(['agree']);
    });

    it('takes a later set from another frame of the page in place of its own', () => {
      document.body.innerHTML = `<input data-geniro-answer="why" id="why">`;
      run();
      restore({ why: 'first' });

      restore({});

      expect((document.getElementById('why') as HTMLInputElement).value).toBe(
        '',
      );
      expect(api().answers()).toEqual({});
    });
  });

  describe('geniro.chart (ECharts)', () => {
    const fakeEcharts = () => {
      const instance = {
        setOption: vi.fn(),
        setTheme: vi.fn(),
        resize: vi.fn(),
        isDisposed: () => false,
      };
      const init = vi.fn(() => instance);
      win.echarts = { init };
      return { init, instance };
    };

    it('creates the chart in the app’s palette and hands it the option', () => {
      const { init, instance } = fakeEcharts();
      document.documentElement.style.setProperty(
        '--geniro-chart-1',
        'sentinel-1',
      );
      document.body.innerHTML = '<div id="c"></div>';
      run();

      const option = { series: [] };
      expect(geniro().chart('#c', option)).toBe(instance);

      const [el, theme] = init.mock.calls[0] as unknown as [
        Element,
        { color: string[]; backgroundColor: string },
      ];
      expect(el.id).toBe('c');
      expect(theme.color[0]).toBe('sentinel-1');
      expect(theme.color).toHaveLength(5);
      expect(theme.backgroundColor).toBe('transparent');
      expect(instance.setOption).toHaveBeenCalledWith(option);
    });

    it('re-themes the chart when the host’s theme changes, and only then', async () => {
      const { instance } = fakeEcharts();
      document.body.innerHTML = '<div id="c"></div>';
      run();
      geniro().chart('#c', {});
      await flush();

      retheme();
      expect(instance.setTheme).not.toHaveBeenCalled();

      document.documentElement.style.setProperty(
        '--geniro-chart-1',
        'sentinel-dark',
      );
      retheme();
      expect(instance.setTheme).toHaveBeenCalledTimes(1);
      const [theme] = instance.setTheme.mock.calls[0] as unknown as [
        { color: string[] },
      ];
      expect(theme.color[0]).toBe('sentinel-dark');
    });

    it('says what is missing when ECharts was never loaded', () => {
      document.body.innerHTML = '<div id="c"></div>';
      run();
      expect(() => geniro().chart('#c', {})).toThrow(/ECharts/);
    });

    it('says so when the target matches nothing', () => {
      fakeEcharts();
      run();
      expect(() => geniro().chart('#nowhere', {})).toThrow(/#nowhere/);
    });

    it('resizes with its element, and lets go of it once the chart is disposed', () => {
      let onResize: () => void = () => undefined;
      const disconnect = vi.fn();
      (win as Record<string, unknown>).ResizeObserver = class {
        constructor(callback: () => void) {
          onResize = callback;
        }
        observe(): void {}
        disconnect = disconnect;
      };
      const { instance } = fakeEcharts();
      let disposed = false;
      instance.isDisposed = () => disposed;
      document.body.innerHTML = '<div id="c"></div>';
      run();
      geniro().chart('#c', {});

      onResize();
      expect(instance.resize).toHaveBeenCalledTimes(1);

      disposed = true;
      onResize();
      expect(instance.resize).toHaveBeenCalledTimes(1);
      expect(disconnect).toHaveBeenCalledTimes(1);
    });

    it('does not re-theme a chart the page disposed', () => {
      const { instance } = fakeEcharts();
      document.body.innerHTML = '<div id="c"></div>';
      run();
      geniro().chart('#c', {});
      instance.isDisposed = () => true;

      document.documentElement.style.setProperty(
        '--geniro-chart-1',
        'sentinel-dark',
      );
      retheme();

      expect(instance.setTheme).not.toHaveBeenCalled();
    });
  });

  describe('the page’s own echarts.init', () => {
    const fakeEcharts = () => {
      const instance = {
        setOption: vi.fn(),
        setTheme: vi.fn(),
        resize: vi.fn(),
        isDisposed: () => false,
      };
      const init = vi.fn((..._args: unknown[]) => instance);
      return { init, instance };
    };
    const observeResizes = (): [Element, () => void][] => {
      const observed: [Element, () => void][] = [];
      (win as Record<string, unknown>).ResizeObserver = class {
        private readonly callback: () => void;
        constructor(callback: () => void) {
          this.callback = callback;
        }
        observe(el: Element): void {
          observed.push([el, this.callback]);
        }
        disconnect(): void {}
      };
      return observed;
    };
    const echarts = (): { init: (...args: unknown[]) => unknown } =>
      win.echarts as never;
    const themeOf = (init: ReturnType<typeof fakeEcharts>['init']) =>
      init.mock.calls[0]![1] as { color: string[] } | string | undefined;

    beforeEach(() => {
      document.body.innerHTML = '<div id="c"></div>';
      document.documentElement.style.setProperty('--geniro-chart-1', 'light-1');
    });

    const switchTheme = (): void => {
      document.documentElement.style.setProperty('--geniro-chart-1', 'dark-1');
      retheme();
    };

    it('draws a chart with no theme of its own in the app’s, and follows a switch', () => {
      const { init, instance } = fakeEcharts();
      run();
      win.echarts = { init };

      expect(
        echarts().init(document.getElementById('c'), undefined, {
          renderer: 'svg',
        }),
      ).toBe(instance);
      expect((themeOf(init) as { color: string[] }).color[0]).toBe('light-1');
      expect(init.mock.calls[0]![2]).toEqual({ renderer: 'svg' });

      switchTheme();
      const [next] = instance.setTheme.mock.calls[0] as unknown as [
        { color: string[] },
      ];
      expect(next.color[0]).toBe('dark-1');
    });

    it('catches init when the library assigns its global before it puts init on it', () => {
      const { init } = fakeEcharts();
      run();
      const global: Record<string, unknown> = {};
      win.echarts = global;
      global.init = init;

      echarts().init(document.getElementById('c'));

      expect((themeOf(init) as { color: string[] }).color[0]).toBe('light-1');
    });

    it('treats ECharts’ stock dark and default themes as no theme', () => {
      for (const stock of ['dark', 'default', null]) {
        const { init } = fakeEcharts();
        win.echarts = { init };
        run();
        echarts().init(document.getElementById('c'), stock);
        expect((themeOf(init) as { color: string[] }).color[0]).toBe('light-1');
        Reflect.deleteProperty(win, 'geniro');
        Reflect.deleteProperty(win, 'echarts');
      }
    });

    it('leaves a theme the page named or built itself, and does not re-theme it', () => {
      for (const own of ['brand', { color: ['#ff0000'] }]) {
        const { init, instance } = fakeEcharts();
        win.echarts = { init };
        run();
        echarts().init(document.getElementById('c'), own);
        expect(themeOf(init)).toBe(own);
        switchTheme();
        expect(instance.setTheme).not.toHaveBeenCalled();
        Reflect.deleteProperty(win, 'geniro');
        Reflect.deleteProperty(win, 'echarts');
        document.documentElement.style.setProperty(
          '--geniro-chart-1',
          'light-1',
        );
      }
    });

    it('leaves a prototype’s own chart as the page drew it, while geniro.chart still themes', () => {
      const { init, instance } = fakeEcharts();
      run('prototype');
      win.echarts = { init };

      echarts().init(document.getElementById('c'));
      expect(themeOf(init)).toBeUndefined();
      switchTheme();
      expect(instance.setTheme).not.toHaveBeenCalled();

      geniro().chart('#c', {});
      expect((init.mock.calls[1]![1] as { color: string[] }).color[0]).toBe(
        'dark-1',
      );
    });

    it('redraws the page’s own chart when its element changes size, watching it once', () => {
      const observed = observeResizes();
      const { init, instance } = fakeEcharts();
      run();
      win.echarts = { init };
      const el = document.getElementById('c')!;

      echarts().init(el);
      echarts().init(el);
      expect(observed.map(([target]) => target)).toEqual([el]);
      observed[0]![1]();
      expect(instance.resize).toHaveBeenCalledTimes(1);

      geniro().chart('#c', {});
      expect(observed).toHaveLength(1);
    });

    it('redraws a chart with a theme of its own, and a prototype’s, leaving their look as drawn', () => {
      for (const [kind, chosen] of [
        [null, 'brand'],
        ['prototype', undefined],
      ] as const) {
        const observed = observeResizes();
        const { init, instance } = fakeEcharts();
        run(kind);
        win.echarts = { init };

        echarts().init(document.getElementById('c'), chosen);

        expect(themeOf(init)).toBe(chosen);
        observed[0]![1]();
        expect(instance.resize).toHaveBeenCalledTimes(1);
        Reflect.deleteProperty(win, 'geniro');
        Reflect.deleteProperty(win, 'echarts');
      }
    });

    it('hands the page the same chart again for the same element, tracked once', () => {
      const { init, instance } = fakeEcharts();
      run();
      win.echarts = { init };
      echarts().init(document.getElementById('c'));
      geniro().chart('#c', {});

      switchTheme();

      expect(instance.setTheme).toHaveBeenCalledTimes(1);
    });
  });

  describe('Chart.js', () => {
    const fakeChart = () => ({
      defaults: {
        color: 'default',
        borderColor: 'default',
        font: { family: 'default' },
      },
      register: vi.fn(),
      instances: {} as Record<string, { update: (mode: string) => void }>,
    });
    type Plugin = {
      beforeInit: (chart: unknown) => void;
      beforeUpdate: (chart: unknown) => void;
    };

    it('recolours what it coloured when the theme changes, never what the page coloured', () => {
      document.documentElement.style.setProperty('--geniro-chart-1', 'light-1');
      document.documentElement.style.setProperty('--geniro-chart-2', 'light-2');
      run();
      const Chart = fakeChart();
      win.Chart = Chart;
      const plugin = Chart.register.mock.calls[0]![0] as Plugin;
      const ours: Record<string, unknown> = { data: [1] };
      const later: Record<string, unknown> = { data: [2] };
      const chart = {
        config: { type: 'bar' },
        data: { datasets: [ours, later] },
      };
      plugin.beforeInit(chart);
      // The page highlights a series itself after the chart exists.
      later.backgroundColor = 'page-highlight';

      document.documentElement.style.setProperty('--geniro-chart-1', 'dark-1');
      document.documentElement.style.setProperty('--geniro-chart-2', 'dark-2');
      plugin.beforeUpdate(chart);

      expect(ours.backgroundColor).toBe('dark-1');
      expect(later.backgroundColor).toBe('page-highlight');
    });

    it('takes the app’s defaults the moment the library assigns its global', () => {
      // A page builds its chart in a body script, before DOMContentLoaded —
      // the defaults have to be in place by then.
      document.documentElement.style.setProperty(
        '--geniro-muted',
        'sentinel-muted',
      );
      run();
      const Chart = fakeChart();
      win.Chart = Chart;

      expect(win.Chart).toBe(Chart);
      expect(Chart.defaults.color).toBe('sentinel-muted');
      expect(Chart.register).toHaveBeenCalledTimes(1);
    });

    it('colours the datasets the page left uncoloured, and only those', () => {
      document.documentElement.style.setProperty(
        '--geniro-chart-1',
        'sentinel-1',
      );
      document.documentElement.style.setProperty(
        '--geniro-chart-2',
        'sentinel-2',
      );
      run();
      const Chart = fakeChart();
      win.Chart = Chart;
      const plugin = Chart.register.mock.calls[0]![0] as Plugin;

      const mine = { data: [1], borderColor: 'page-own' };
      const blank: Record<string, unknown> = { data: [1] };
      const third: Record<string, unknown> = { data: [2] };
      plugin.beforeInit({
        config: { type: 'line' },
        data: { datasets: [blank, mine, third] },
      });

      // The colour follows the dataset's POSITION, so a series keeps its colour
      // whichever of its neighbours the page coloured itself.
      expect(blank.borderColor).toBe('sentinel-1');
      expect(mine.borderColor).toBe('page-own');
      expect(third.borderColor).toBe('#0b78b8');
    });

    it('gives a pie one colour per slice', () => {
      document.documentElement.style.setProperty(
        '--geniro-chart-2',
        'sentinel-2',
      );
      run();
      const Chart = fakeChart();
      win.Chart = Chart;
      const plugin = Chart.register.mock.calls[0]![0] as Plugin;

      const slices: Record<string, unknown> = { data: [3, 2, 1] };
      plugin.beforeInit({
        config: { type: 'doughnut' },
        data: { datasets: [slices] },
      });

      expect(slices.backgroundColor).toEqual([
        '#3d3d3d',
        'sentinel-2',
        '#0b78b8',
      ]);
    });

    it('updates every chart when the theme changes', () => {
      run();
      const Chart = fakeChart();
      win.Chart = Chart;
      const update = vi.fn();
      Chart.instances = { 0: { update } };

      document.documentElement.style.setProperty(
        '--geniro-muted',
        'sentinel-dark',
      );
      retheme();

      expect(Chart.defaults.color).toBe('sentinel-dark');
      expect(update).toHaveBeenCalledWith('none');
    });
  });

  describe('Mermaid', () => {
    type MermaidConfig = {
      startOnLoad: boolean;
      theme: string;
      securityLevel?: string;
      themeVariables: { textColor?: string; darkMode?: boolean };
    };
    const fakeMermaid = () => {
      // Held apart from the object: the runtime wraps `initialize` to keep the
      // page's own options, and these record what reaches the library.
      const initialize = vi.fn();
      const run = vi.fn(() => Promise.resolve());
      win.mermaid = { initialize, run };
      return { initialize, run };
    };
    const lastConfig = (initialize: ReturnType<typeof vi.fn>): MermaidConfig =>
      initialize.mock.calls.at(-1)![0] as MermaidConfig;

    it('draws the page’s diagrams in the app’s theme once the page is loaded', async () => {
      const { initialize, run: draw } = fakeMermaid();
      document.body.innerHTML =
        '<pre class="mermaid">flowchart LR\n A --> B</pre>';
      run();
      await flush();

      const config = lastConfig(initialize);
      expect(config.startOnLoad).toBe(false);
      expect(config.theme).toBe('base');
      expect(config.themeVariables.textColor).toBe('#171717');
      expect(config.themeVariables.darkMode).toBe(false);
      const [arg] = draw.mock.calls[0] as unknown as [{ nodes: Element[] }];
      expect(arg.nodes).toHaveLength(1);
    });

    it('tells Mermaid the ground is dark when the host’s theme is', async () => {
      const { initialize } = fakeMermaid();
      document.documentElement.style.setProperty('--geniro-bg', '#181818');
      document.body.innerHTML = '<pre class="mermaid">flowchart LR\n A</pre>';
      run();
      await flush();
      expect(lastConfig(initialize).themeVariables.darkMode).toBe(true);
    });

    it('asks the OS whether it is dark when the ground is not a hex colour', async () => {
      // A host token like `oklch(…)` has no luminance this runtime can read,
      // so the ground's darkness falls back to the media query.
      const { initialize } = fakeMermaid();
      const matchMedia = vi.fn(() => ({ matches: true }));
      win.matchMedia = matchMedia as never;
      document.documentElement.style.setProperty('--geniro-bg', 'sentinel-bg');
      document.body.innerHTML = '<pre class="mermaid">flowchart LR\n A</pre>';
      run();
      await flush();
      expect(matchMedia).toHaveBeenCalledWith('(prefers-color-scheme: dark)');
      expect(lastConfig(initialize).themeVariables.darkMode).toBe(true);
      Reflect.deleteProperty(win, 'matchMedia');
    });

    it('logs a diagram Mermaid could not draw instead of leaving the rejection unhandled', async () => {
      const { run: draw } = fakeMermaid();
      const failure = new Error('Parse error on line 1');
      draw.mockImplementation(() => Promise.reject(failure));
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      document.body.innerHTML = '<pre class="mermaid">not a diagram</pre>';
      run();
      await flush();
      await flush();
      expect(warn).toHaveBeenCalledWith(
        'geniro: a mermaid diagram could not be drawn',
        failure,
      );
    });

    it('draws a diagram again from its SOURCE when the theme changes, markup included', async () => {
      const { run: draw } = fakeMermaid();
      document.body.innerHTML =
        '<pre class="mermaid">flowchart LR\n A["one<br>two"] --> B</pre>';
      run();
      await flush();
      const node = document.querySelector('.mermaid')!;
      const source = node.innerHTML;
      // What mermaid itself does to a drawn diagram.
      node.innerHTML = '<svg></svg>';
      node.setAttribute('data-processed', 'true');

      document.documentElement.style.setProperty('--geniro-fg', 'sentinel-fg');
      retheme();

      // The label's <br> survives: a textContent copy would have drawn "onetwo".
      expect(node.innerHTML).toBe(source);
      expect(node.innerHTML).toContain('<br>');
      expect(node.hasAttribute('data-processed')).toBe(false);
      expect(draw).toHaveBeenCalledTimes(2);
    });

    it('keeps the page’s own Mermaid options under the theme', async () => {
      const { initialize } = fakeMermaid();
      document.body.innerHTML = '<pre class="mermaid">flowchart LR\n A</pre>';
      run();
      // The page's own body script, after the library loaded.
      (win.mermaid as { initialize: (c: unknown) => void }).initialize({
        securityLevel: 'loose',
      });
      await flush();

      const config = lastConfig(initialize);
      expect(config.securityLevel).toBe('loose');
      expect(config.theme).toBe('base');
    });

    it('gives a page that picked its own Mermaid theme that theme, and its own variables', async () => {
      const { initialize } = fakeMermaid();
      document.body.innerHTML = '<pre class="mermaid">flowchart LR\n A</pre>';
      run();
      (win.mermaid as { initialize: (c: unknown) => void }).initialize({
        theme: 'dark',
        themeVariables: { textColor: 'page-text' },
      });
      await flush();

      const config = lastConfig(initialize) as MermaidConfig & {
        themeVariables: Record<string, unknown>;
      };
      expect(config.theme).toBe('dark');
      expect(config.themeVariables.textColor).toBe('page-text');
      expect(config.themeVariables.primaryColor).toBeUndefined();
    });

    it('leaves a diagram the page drew itself alone rather than redraw its SVG', async () => {
      const { run: draw } = fakeMermaid();
      document.body.innerHTML =
        '<pre class="mermaid" data-processed="true"><svg></svg></pre>';
      run();
      await flush();

      const node = document.querySelector('.mermaid')!;
      expect(node.hasAttribute('data-geniro-source')).toBe(false);
      expect(draw).not.toHaveBeenCalled();
    });
  });

  it('turns Lucide placeholders into icons and highlights code once loaded', async () => {
    const createIcons = vi.fn();
    const highlightAll = vi.fn();
    win.lucide = { createIcons };
    win.hljs = { highlightAll };
    run();
    await flush();
    expect(createIcons).toHaveBeenCalledTimes(1);
    expect(highlightAll).toHaveBeenCalledTimes(1);
  });

  describe('a local path beside a copied picture', () => {
    const URI = 'data:image/png;base64,AAAA';
    const OTHER = 'data:image/png;base64,BBBB';
    const shown = async (html: string): Promise<HTMLElement> => {
      document.body.innerHTML = html;
      run();
      await flush();
      return document.getElementById('held')!;
    };

    it('repoints the link around the picture, which a lightbox reads on click', async () => {
      const link = await shown(
        `<a id="held" href="/tmp/shots/a.png"><img src="${URI}"></a>`,
      );
      expect(link.getAttribute('href')).toBe(URI);
    });

    it('repoints a data attribute, on a wrapper further out or on the picture itself', async () => {
      const wrapper = await shown(
        `<div id="held" data-src="file:///tmp/a.JPEG"><span><img data-full=" /tmp/a.webp " src="${URI}"></span></div>`,
      );
      expect(wrapper.dataset['src']).toBe(URI);
      expect(wrapper.querySelector('img')!.dataset['full']).toBe(URI);
    });

    it('leaves alone an element holding two pictures, whose path could mean either', async () => {
      const wrapper = await shown(
        `<a id="held" href="/tmp/a.png"><img src="${URI}"><img src="${OTHER}"></a>`,
      );
      expect(wrapper.getAttribute('href')).toBe('/tmp/a.png');
    });

    it('leaves alone what names no local picture', async () => {
      const wrapper = await shown(
        `<a id="held" href="/tmp/report.pdf" data-web="https://example.com/a.png" data-cdn="//example.com/a.png"><img src="${URI}"></a>`,
      );
      expect(wrapper.getAttribute('href')).toBe('/tmp/report.pdf');
      expect(wrapper.dataset['web']).toBe('https://example.com/a.png');
      expect(wrapper.dataset['cdn']).toBe('//example.com/a.png');
    });

    it('leaves alone other attributes, and a picture that was not copied in', async () => {
      const wrapper = await shown(
        `<a id="held" title="/tmp/a.png"><img src="${URI}"></a><a id="plain" href="/tmp/b.png"><img src="https://example.com/b.png"></a>`,
      );
      expect(wrapper.getAttribute('title')).toBe('/tmp/a.png');
      expect(document.getElementById('plain')!.getAttribute('href')).toBe(
        '/tmp/b.png',
      );
    });
  });

  it('tells a page listener about the new theme, and survives one that throws', () => {
    run();
    const seen: string[] = [];
    geniro().onTheme(() => {
      throw new Error('page bug');
    });
    geniro().onTheme((theme) => seen.push(theme.fg));
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    document.documentElement.style.setProperty('--geniro-fg', 'sentinel-fg');
    retheme();

    expect(seen).toEqual(['sentinel-fg']);
  });

  describe('a <dialog> closed from its method="dialog" form', () => {
    let submits: (Element | null)[];
    const countSubmits = (event: Event): void => {
      submits.push((event as SubmitEvent).submitter);
    };
    const dialog = (): HTMLDialogElement =>
      document.querySelector('dialog') as HTMLDialogElement;
    const press = (selector: string): MouseEvent => {
      const click = new MouseEvent('click', {
        bubbles: true,
        cancelable: true,
        button: 0,
      });
      document.querySelector(selector)?.dispatchEvent(click);
      return click;
    };
    const open = (body: string): void => {
      document.body.innerHTML = body;
      document.querySelector('dialog')?.setAttribute('open', '');
      run();
    };

    const nativeClose = Object.getOwnPropertyDescriptor(
      HTMLDialogElement.prototype,
      'close',
    );

    beforeEach(() => {
      submits = [];
      document.addEventListener('submit', countSubmits);
      Object.defineProperty(HTMLDialogElement.prototype, 'close', {
        configurable: true,
        writable: true,
        value(this: HTMLDialogElement, result?: string) {
          if (!this.open) {
            return;
          }
          if (result !== undefined) {
            this.returnValue = result;
          }
          this.removeAttribute('open');
        },
      });
    });

    afterEach(() => {
      if (nativeClose) {
        Object.defineProperty(
          HTMLDialogElement.prototype,
          'close',
          nativeClose,
        );
      } else {
        Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
      }
    });

    it('closes the dialog its button sits in, which a frame without allow-forms never submits', () => {
      open(
        '<dialog><p>Read only</p><form method="dialog"><button id="close">Close</button></form></dialog>',
      );

      const click = press('#close');

      expect(dialog().open).toBe(false);
      expect(click.defaultPrevented).toBe(true);
      expect(submits).toEqual([document.getElementById('close')]);
    });

    it('closes with the button value as the return value, and leaves it alone for a button with none', () => {
      open(
        '<dialog><form method="dialog"><button id="yes" value="confirm">Yes</button><button id="no">No</button></form></dialog>',
      );
      dialog().returnValue = 'before';

      press('#yes');
      expect(dialog().returnValue).toBe('confirm');

      dialog().setAttribute('open', '');
      dialog().returnValue = 'before';
      press('#no');
      expect(dialog().open).toBe(false);
      expect(dialog().returnValue).toBe('before');
    });

    it.each([
      [
        'an <input type="submit">',
        '<input type="submit" id="close" value="Done">',
      ],
      [
        'an <input type="image">',
        '<input type="image" id="close" alt="Close">',
      ],
    ])('closes from %s too', (_, control) => {
      open(`<dialog><form method="dialog">${control}</form></dialog>`);
      press('#close');
      expect(dialog().open).toBe(false);
    });

    it('takes the method from the button when it names one', () => {
      open(
        '<dialog><form><button id="close" formmethod="dialog">Close</button></form></dialog>',
      );
      press('#close');
      expect(dialog().open).toBe(false);
    });

    it.each([
      [
        'the page cancels the submit event',
        () =>
          document
            .querySelector('form')
            ?.addEventListener('submit', (event) => event.preventDefault()),
      ],
      [
        'the page cancels the click',
        () =>
          document
            .getElementById('close')
            ?.addEventListener('click', (event) => event.preventDefault()),
      ],
    ])('keeps the dialog open when %s', (_, cancel) => {
      open(
        '<dialog><form method="dialog"><button id="close">Close</button></form></dialog>',
      );
      cancel();
      press('#close');
      expect(dialog().open).toBe(true);
    });

    it('keeps the dialog open while a required field is empty, and closes once it is filled', () => {
      open(
        '<dialog><form method="dialog"><input id="name" required><button id="close">Save</button></form></dialog>',
      );

      press('#close');
      expect(dialog().open).toBe(true);
      expect(submits).toEqual([]);

      (document.getElementById('name') as HTMLInputElement).value = 'Ann';
      press('#close');
      expect(dialog().open).toBe(false);
    });

    it.each([
      [
        'a form marked novalidate',
        '<dialog><form method="dialog" novalidate><input required><button id="close">Close</button></form></dialog>',
      ],
      [
        'a button marked formnovalidate',
        '<dialog><form method="dialog"><input required><button id="close" formnovalidate>Cancel</button></form></dialog>',
      ],
    ])('skips validation for %s', (_, body) => {
      open(body);
      press('#close');
      expect(dialog().open).toBe(false);
    });

    it('leaves a press of another mouse button alone', () => {
      open(
        '<dialog><form method="dialog"><button id="close">Close</button></form></dialog>',
      );
      const click = new MouseEvent('click', {
        bubbles: true,
        cancelable: true,
        button: 1,
      });
      document.getElementById('close')?.dispatchEvent(click);
      expect(click.defaultPrevented).toBe(false);
      expect(dialog().open).toBe(true);
    });

    it('leaves a dialog that is already closed alone', () => {
      document.body.innerHTML =
        '<dialog><form method="dialog"><button id="close">Close</button></form></dialog>';
      run();
      const click = press('#close');
      expect(click.defaultPrevented).toBe(false);
    });

    describe('Enter in a form with no submit button', () => {
      const enter = (
        selector: string,
        init: KeyboardEventInit = {},
      ): KeyboardEvent => {
        const key = new KeyboardEvent('keydown', {
          key: 'Enter',
          bubbles: true,
          cancelable: true,
          ...init,
        });
        document.querySelector(selector)?.dispatchEvent(key);
        return key;
      };

      it('closes the dialog from its one text field, as a browser submits such a form', () => {
        open(
          '<dialog><form method="dialog"><input id="name" value="Ann"></form></dialog>',
        );
        dialog().returnValue = 'before';

        const key = enter('#name');

        expect(dialog().open).toBe(false);
        expect(key.defaultPrevented).toBe(true);
        expect(submits).toEqual([null]);
        expect(dialog().returnValue).toBe('before');
      });

      it('closes on Shift+Enter too, as the browser does', () => {
        open('<dialog><form method="dialog"><input id="name"></form></dialog>');
        enter('#name', { shiftKey: true });
        expect(dialog().open).toBe(false);
      });

      it('keeps the dialog open while that field is required and empty', () => {
        open(
          '<dialog><form method="dialog"><input id="name" required></form></dialog>',
        );
        enter('#name');
        expect(dialog().open).toBe(true);
        expect(submits).toEqual([]);
      });

      it.each([
        [
          'the page cancels the submit event',
          () =>
            document
              .querySelector('form')
              ?.addEventListener('submit', (event) => event.preventDefault()),
        ],
        [
          'the page cancels the key',
          () =>
            document
              .getElementById('name')
              ?.addEventListener('keydown', (event) => event.preventDefault()),
        ],
      ])('keeps the dialog open when %s', (_, cancel) => {
        open('<dialog><form method="dialog"><input id="name"></form></dialog>');
        cancel();
        enter('#name');
        expect(dialog().open).toBe(true);
      });

      it.each([
        [
          'a form with two text fields',
          '<dialog><form method="dialog"><input id="name"><input id="other"></form></dialog>',
          {},
        ],
        [
          'a form with a submit button, which Enter reaches as a click',
          '<dialog><form method="dialog"><input id="name"><button>Close</button></form></dialog>',
          {},
        ],
        [
          'a textarea',
          '<dialog><form method="dialog"><textarea id="name"></textarea></form></dialog>',
          {},
        ],
        [
          'a checkbox',
          '<dialog><form method="dialog"><input id="name" type="checkbox"></form></dialog>',
          {},
        ],
        [
          'a checkbox beside one text field',
          '<dialog><form method="dialog"><input><input id="name" type="checkbox"></form></dialog>',
          {},
        ],
        [
          'Ctrl+Enter',
          '<dialog><form method="dialog"><input id="name"></form></dialog>',
          { ctrlKey: true },
        ],
        [
          'Cmd+Enter',
          '<dialog><form method="dialog"><input id="name"></form></dialog>',
          { metaKey: true },
        ],
        [
          'Enter that ends a composition',
          '<dialog><form method="dialog"><input id="name"></form></dialog>',
          { isComposing: true },
        ],
        [
          'a form of another method',
          '<dialog><form><input id="name"></form></dialog>',
          {},
        ],
      ])('leaves the key alone in %s', (_, body, init) => {
        open(body);
        const key = enter('#name', init);
        expect(key.defaultPrevented).toBe(false);
        expect(dialog().open).toBe(true);
      });
    });

    it.each([
      [
        'a form of another method',
        '<dialog><form><button id="close">Send</button></form></dialog>',
      ],
      [
        'a plain button',
        '<dialog><form method="dialog"><button id="close" type="button">Close</button></form></dialog>',
      ],
      [
        'a button whose formmethod overrides the dialog method',
        '<dialog><form method="dialog"><button id="close" formmethod="get">Send</button></form></dialog>',
      ],
      [
        'a dialog form outside any dialog',
        '<div><form method="dialog"><button id="close">Close</button></form></div><dialog></dialog>',
      ],
    ])('leaves the click alone for %s', (_, body) => {
      open(body);
      const click = press('#close');
      expect(click.defaultPrevented).toBe(false);
      expect(dialog().open).toBe(true);
    });
  });
});

/**
 * The component pass of a version of the new format, RUN against a page built
 * from every component, as the page carries it.
 */
describe('the component pass', () => {
  type Win = Window & Record<string, unknown>;
  const win = window as unknown as Win;
  const observers: MutationObserver[] = [];
  const listeners: [string, EventListenerOrEventListenerObject][] = [];
  const documentListeners: [
    string,
    EventListenerOrEventListenerObject,
    boolean,
  ][] = [];
  const flush = (): Promise<void> =>
    new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  const run = async (
    body: string,
    format: 'legacy' | 'components' = 'components',
  ): Promise<void> => {
    document.body.innerHTML = body;
    (new Function(artifactRuntimeScript('report', format)) as () => void)();
    await flush();
    await flush();
  };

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
    const add = window.addEventListener.bind(window);
    vi.spyOn(window, 'addEventListener').mockImplementation(
      (type: string, handler: EventListenerOrEventListenerObject) => {
        listeners.push([type, handler]);
        add(type, handler);
      },
    );
    const addToDocument = document.addEventListener.bind(document);
    vi.spyOn(document, 'addEventListener').mockImplementation(((
      type: string,
      handler: EventListenerOrEventListenerObject,
      capture?: boolean,
    ) => {
      documentListeners.push([type, handler, capture === true]);
      addToDocument(type, handler, capture);
    }) as typeof document.addEventListener);
  });

  afterEach(async () => {
    await flush();
    observers.splice(0).forEach((observer) => observer.disconnect());
    await flush();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    for (const [type, handler] of listeners.splice(0)) {
      window.removeEventListener(type, handler);
    }
    for (const [type, handler, capture] of documentListeners.splice(0)) {
      document.removeEventListener(type, handler, capture);
    }
    Reflect.deleteProperty(win, 'geniro');
    Reflect.deleteProperty(win, 'echarts');
    document.head.innerHTML = '';
    document.body.innerHTML = '';
  });

  const EVERY_COMPONENT = [
    '<g-header><h1>Release</h1><g-badge tone="warning">Waiting</g-badge><span>v3</span></g-header>',
    '<g-stats><g-stat label="Open" value="42" delta="+3" tone="good"></g-stat><g-stat label="Spend" value="$12,480.75"></g-stat></g-stats>',
    '<g-table><table><thead><tr><th>Run</th><th>Rows</th></tr></thead><tbody><tr><td>a</td><td>1 204</td></tr></tbody></table></g-table>',
    '<g-table matrix><table><tr><th>Region</th><th>Q1</th></tr><tr><td>EU</td><td>4</td></tr></table></g-table>',
    '<g-grid cols="2"><g-card><h3>A</h3><g-card><p>nested</p></g-card></g-card></g-grid>',
    '<g-steps><g-step state="done" title="Build">ok</g-step><g-step state="now" title="Check"></g-step></g-steps>',
    '<g-details summary="More" open><p>x</p></g-details>',
    '<g-tabs><g-tab label="One"><p>1</p></g-tab><g-tab label="Two"><p>2</p></g-tab></g-tabs>',
    '<g-board><g-column title="Todo"><g-item>a</g-item></g-column><g-column title="Done"></g-column></g-board>',
    '<g-progress value="39" max="54" label="Checks" note="39 of 54"></g-progress>',
    '<g-chart height="200" label="Spend"><script type="application/json">{"series":[]}</script></g-chart>',
    '<g-code lang="text">a &lt; b</g-code>',
    '<g-compare><g-option title="Ship" pick><dl><dt>Risk</dt><dd>low</dd></dl></g-option></g-compare>',
    '<g-choice name="when" label="When"><option value="A">Now</option><option value="B">Later</option></g-choice>',
    '<g-field name="note" label="Note" type="textarea"></g-field>',
    '<g-button href="https://example.com/pr/1">PR</g-button><g-button open="/tmp/out" variant="secondary">Folder</g-button>',
    '<g-custom label="Mine"><style>p { color: red } body { margin: 0 }</style><p style="color: red; border-radius: 4px">own</p></g-custom>',
  ].join('');

  it('upgrades every component and writes no colour, radius or radius-named property into a style attribute outside g-custom', async () => {
    await run(EVERY_COMPONENT);

    expect(document.querySelectorAll('[data-g-ready]').length).toBeGreaterThan(
      15,
    );
    const styled = Array.from(document.querySelectorAll('[style]')).filter(
      (element) => !element.closest('g-custom'),
    );
    expect(styled.length).toBeGreaterThan(0);
    for (const element of styled) {
      const style = (element as HTMLElement).style;
      for (let i = 0; i < style.length; i++) {
        const property = style[i]!;
        expect(property, element.outerHTML).not.toMatch(
          /color|background|border|shadow|outline|fill|stroke|radius/,
        );
      }
    }
    expect(
      (document.querySelector('g-custom p') as HTMLElement).style.borderRadius,
    ).toBe('4px');
  });

  it('builds each component’s parts from what the agent wrote', async () => {
    await run(EVERY_COMPONENT);

    const stat = document.querySelector('g-stat')!;
    expect(stat.querySelector('[data-g="label"]')!.textContent).toBe('Open');
    expect(stat.querySelector('[data-g="value"]')!.textContent).toBe('42');
    expect(
      document.querySelectorAll('g-stat')[1]!.hasAttribute('data-g-long'),
    ).toBe(true);
    const marks = Array.from(
      document.querySelectorAll('g-step [data-g="mark"]'),
      (m) => m.textContent,
    );
    expect(marks).toEqual(['✓', '2']);
    expect(
      document
        .querySelector('g-step[state="now"]')!
        .getAttribute('aria-current'),
    ).toBe('step');
    expect(document.querySelector('g-step')!.hasAttribute('title')).toBe(false);
    expect(
      document.querySelector('g-details > details')!.hasAttribute('open'),
    ).toBe(true);
    expect(document.querySelector('g-details summary')!.textContent).toBe(
      'More',
    );
    const heads = Array.from(
      document.querySelectorAll('g-column [data-g="head"]'),
      (h) => h.textContent,
    );
    expect(heads).toEqual(['Todo1', 'Done0']);
    expect(
      document.querySelector('g-column:last-child [data-g="empty"]'),
    ).not.toBeNull();
    const bar = document.querySelector('g-progress [role="progressbar"]')!;
    expect(bar.getAttribute('aria-valuenow')).toBe('39');
    expect(
      (bar.querySelector('[data-g="fill"]') as HTMLElement).style.width,
    ).toMatch(/^72\.2/);
    expect(
      document.querySelector('g-progress [data-g="label"]')!.textContent,
    ).toBe('Checks39 of 54');
    expect(
      (document.querySelector('g-chart [data-g="canvas"]') as HTMLElement).style
        .height,
    ).toBe('200px');
    expect(
      document
        .querySelector('g-chart [data-g="canvas"]')!
        .getAttribute('aria-label'),
    ).toBe('Spend');
    expect(document.querySelector('g-code pre code')!.textContent).toBe(
      'a < b',
    );
    expect(document.querySelector('g-code [data-g="copy"]')).not.toBeNull();
    expect(
      document
        .querySelector('g-option [data-g="title"] g-badge')!
        .getAttribute('tone'),
    ).toBe('success');
    expect(document.querySelector('g-button a')!.getAttribute('href')).toBe(
      'https://example.com/pr/1',
    );
    expect(
      document
        .querySelector('g-button button')!
        .getAttribute('data-geniro-open'),
    ).toBe('/tmp/out');
    expect(document.querySelector('g-custom [data-g="tag"]')!.textContent).toBe(
      'Mine',
    );
  });

  it('marks a table’s labels, its title cell, its numeric columns and an empty table', async () => {
    await run(
      '<g-table><table><thead><tr><th>Run</th><th>Owner</th><th>Rows</th></tr></thead><tbody><tr><td>a</td><td>Ann</td><td>1 204</td></tr><tr><td>b</td><td>Bo</td><td>12%</td></tr></tbody></table></g-table>' +
        '<g-table id="empty"><table><thead><tr><th>A</th><th>B</th></tr></thead></table></g-table>',
    );

    const cells = document.querySelectorAll(
      'g-table:first-child tbody tr:first-child td',
    );
    expect(cells[0]!.hasAttribute('data-g-key')).toBe(true);
    expect(cells[1]!.getAttribute('data-g-label')).toBe('Owner');
    expect(cells[1]!.hasAttribute('data-g-num')).toBe(false);
    expect(cells[2]!.hasAttribute('data-g-num')).toBe(true);
    expect(
      document.querySelector('th:last-child')!.hasAttribute('data-g-num'),
    ).toBe(true);
    const empty = document.getElementById('empty')!;
    expect(empty.hasAttribute('data-g-empty')).toBe(true);
    expect(empty.querySelector('[data-g="note"]')!.textContent).toBe(
      'No rows yet',
    );
  });

  describe('when a table does not fit its box', () => {
    beforeEach(() => {
      vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(
        function (this: Element) {
          return this.localName === 'g-table' ||
            this.getAttribute('data-g') === 'scroll'
            ? 320
            : 0;
        },
      );
      vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockImplementation(
        function (this: Element) {
          return this.localName === 'table' ? 750 : 0;
        },
      );
      vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(
        function (this: HTMLElement) {
          return this.localName === 'th' || this.localName === 'td' ? 150 : 0;
        },
      );
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
        function (this: Element) {
          const right =
            this.localName === 'th' || this.localName === 'td'
              ? 150 *
                (Array.prototype.indexOf.call(
                  this.parentElement!.children,
                  this,
                ) +
                  1)
              : 320;
          return DOMRect.fromRect({ x: right - 150, width: 150 });
        },
      );
    });
    const FIVE =
      '<table><thead><tr><th>Case</th><th>Run</th><th>Owner</th><th>Status</th><th>Blocked</th></tr></thead><tbody><tr><td>Payments</td><td>2</td><td>Ann</td><td>Done</td><td>no</td></tr></tbody></table>';

    it('turns each row into a card, keeping every value', async () => {
      await run(`<g-table>${FIVE}</g-table>`);

      const box = document.querySelector('g-table')!;
      expect(box.getAttribute('data-g-mode')).toBe('cards');
      expect(box.querySelectorAll('td[data-g-label]')).toHaveLength(5);
      expect(box.querySelector('[data-g="cue"]')).toBeNull();
    });

    it('scrolls a matrix instead, with its first column held to 40 % and a line naming the columns out of sight', async () => {
      await run(`<g-table matrix>${FIVE}</g-table>`);

      const box = document.querySelector('g-table')!;
      expect(box.getAttribute('data-g-mode')).toBe('scroll');
      expect(box.hasAttribute('data-g-wrap')).toBe(true);
      expect(box.querySelector('[data-g="cue"]')!.textContent).toBe(
        '3 more columns to the right — scroll sideways →',
      );
    });

    it('leaves a table inside g-table to the component, never to the legacy fit', async () => {
      await run(`<g-table>${FIVE}</g-table>`);

      expect(
        document.querySelector('table')!.hasAttribute('data-geniro-wide'),
      ).toBe(false);
    });
  });

  it('switches tabs by click and by arrow key, hiding every other panel', async () => {
    await run(
      '<g-tabs><g-tab label="One"><p>1</p></g-tab><g-tab label="Two"><p>2</p></g-tab></g-tabs>',
    );

    const tabs = Array.from(
      document.querySelectorAll<HTMLButtonElement>('[role="tab"]'),
    );
    const panels = Array.from(document.querySelectorAll<HTMLElement>('g-tab'));
    expect(tabs.map((tab) => tab.textContent)).toEqual(['One', 'Two']);
    expect(panels.map((panel) => panel.hidden)).toEqual([false, true]);
    expect(panels[0]!.getAttribute('aria-labelledby')).toBe(tabs[0]!.id);
    tabs[1]!.click();
    expect(panels.map((panel) => panel.hidden)).toEqual([true, false]);
    tabs[1]!.focus();
    tabs[1]!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }),
    );
    expect(tabs[0]!.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(tabs[0]);
  });

  describe('the words of the components', () => {
    const PAGE =
      '<g-table><table><thead><tr><th>A</th></tr></thead></table></g-table><g-code lang="text">x</g-code><g-compare><g-option title="One" pick></g-option></g-compare><g-chart></g-chart>';
    const wordsOn = async (lang: string | null): Promise<string[]> => {
      document.documentElement.removeAttribute('lang');
      document.body.innerHTML = PAGE;
      (
        new Function(
          artifactRuntimeScript('report', 'components'),
        ) as () => void
      )();
      if (lang !== null) {
        document.documentElement.setAttribute('lang', lang);
      }
      await flush();
      await flush();
      return [
        document.querySelector('g-table [data-g="note"]')!.textContent,
        document.querySelector('g-code [data-g="copy"]')!.textContent,
        document.querySelector('g-option g-badge')!.textContent,
        document.querySelector('g-chart [data-g="state"]')!.textContent,
      ];
    };

    afterEach(() => {
      document.documentElement.removeAttribute('lang');
    });

    it('follows the page’s lang, read once the page is parsed, so a lang the parser meets after the runtime still counts', async () => {
      expect(await wordsOn('ru')).toEqual([
        'Строк пока нет',
        'Копировать',
        'Рекомендую',
        'График не загрузился',
      ]);
    });

    it('is English for a language it has no words for, and for a page with no lang, whatever the browser’s language', async () => {
      vi.spyOn(navigator, 'language', 'get').mockReturnValue('ru-RU');
      const english = [
        'No rows yet',
        'Copy',
        'Recommended',
        'The chart could not load',
      ];
      expect(await wordsOn('de')).toEqual(english);
      expect(await wordsOn(null)).toEqual(english);
    });
  });

  it('shows a diagram mermaid cannot parse as a failed state of its own height, and never hands it to mermaid to draw', async () => {
    win.mermaid = {
      initialize: vi.fn(),
      run: vi.fn(() => Promise.resolve()),
      parse: (text: string) =>
        text.includes('-->')
          ? Promise.resolve({ diagramType: 'flowchart' })
          : Promise.reject(new Error('Syntax error in text')),
    };
    try {
      await run(
        '<g-diagram id="bad">flowchart LR\n  a -- b ==</g-diagram><g-diagram id="good">flowchart LR\n  a --> b</g-diagram>',
      );
      await flush();
      await flush();

      const bad = document.querySelector('#bad')!;
      const state = bad.querySelector<HTMLElement>('[data-g="state"]')!;
      expect(state.textContent).toBe('The diagram could not load');
      expect(parseInt(state.style.height, 10)).toBeGreaterThanOrEqual(160);
      expect(bad.querySelector('pre, svg')).toBeNull();
      expect(
        Array.from(document.querySelectorAll('.mermaid')).map(
          (node) => node.parentElement!.id,
        ),
      ).toEqual(['good']);
    } finally {
      Reflect.deleteProperty(win, 'mermaid');
    }
  });

  it('keeps a chart’s height when it cannot be drawn, so the page does not jump', async () => {
    await run(
      '<g-chart height="200"><script type="application/json">{not json</script></g-chart><g-chart></g-chart>',
    );

    const states = Array.from(
      document.querySelectorAll<HTMLElement>('g-chart [data-g="state"]'),
    );
    expect(states.map((state) => state.style.height)).toEqual([
      '200px',
      '240px',
    ]);
    expect(document.querySelector('g-chart [data-g="canvas"]')).toBeNull();
  });

  it('empties a callout that holds only white space, so it matches :empty and is not drawn, and leaves one with words', async () => {
    await run(
      '<g-callout id="blank">\n   \n</g-callout><g-callout id="said"><b>Note</b></g-callout><g-callout id="plain">Text</g-callout>',
    );

    expect(document.querySelector('#blank')!.matches(':empty')).toBe(true);
    expect(document.querySelector('#said')!.textContent).toBe('Note');
    expect(document.querySelector('#plain')!.textContent).toBe('Text');
  });

  it('saves a g-choice pick as a page answer, and fills a kept one in', async () => {
    const saved: unknown[] = [];
    const hear = (event: Event): void => {
      saved.push((event as CustomEvent).detail);
    };
    window.addEventListener(ARTIFACT_ANSWER_EVENT, hear);
    document.body.innerHTML =
      '<g-choice name="when" label="When"><option value="A">Now</option><option value="B">Later</option></g-choice>';
    (
      new Function(artifactRuntimeScript('report', 'components')) as () => void
    )();
    window.dispatchEvent(
      new CustomEvent(ARTIFACT_ANSWERS_EVENT, {
        detail: { values: { when: 'B' } },
      }),
    );
    await flush();
    await flush();

    const radios = Array.from(
      document.querySelectorAll<HTMLInputElement>('g-choice input'),
    );
    expect(radios.map((radio) => radio.checked)).toEqual([false, true]);
    expect(saved).toEqual([]);
    radios[0]!.click();
    expect(saved).toEqual([{ name: 'when', value: 'A', seq: 1 }]);
  });

  it('scopes a g-custom block’s own rules to the block, the page’s own root to the block itself', async () => {
    await run(
      '<g-custom><style>p { color: red } body, :root { margin: 0 } html .x { color: blue }</style><p>own</p></g-custom><p>page</p>',
    );

    const style = document.querySelector('g-custom style')!;
    const text = style.textContent;
    expect(text).toContain('g-custom[data-g-scope="1"] p');
    expect(text).toMatch(
      /g-custom\[data-g-scope="1"\],\s*g-custom\[data-g-scope="1"\]\s*\{/,
    );
    expect(text).toContain('g-custom[data-g-scope="1"] .x');
    expect(style.hasAttribute('media')).toBe(false);
  });

  it('adds none of it to a legacy version', () => {
    expect(artifactRuntimeScript('report')).toBe(
      artifactRuntimeScript('report', 'legacy'),
    );
    expect(artifactRuntimeScript('report')).not.toContain(
      '---- Components ----',
    );
    expect(artifactRuntimeScript('report')).not.toContain("closest('g-table')");
    expect(artifactRuntimeScript('report', 'components')).toContain(
      '---- Components ----',
    );
  });
});
