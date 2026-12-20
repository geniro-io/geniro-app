// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { contrastScanScript, scanContrast } from './artifact-contrast';

const DARK_GROUND: [number, number, number] = [13, 13, 13];
const LIGHT_GROUND: [number, number, number] = [255, 255, 255];

function page(html: string, bodyStyle = ''): void {
  document.body.setAttribute('style', bodyStyle);
  document.body.innerHTML = html;
}

const placed: Node[] = [];
let unplaced: (text: Node) => boolean = () => false;
let unhit: (text: Node) => boolean = () => false;

/**
 * jsdom lays nothing out, so each text gets a box of its own, and the stack at
 * a point is the text's element, every absolutely positioned box beside it in
 * a container around it (inset over that container, as the pages write it),
 * then the ancestors — leaving out what `pointer-events: none` takes out of a
 * browser's hit test, read from the nearest element that sets it. jsdom's
 * cascade does not put an `!important` sheet rule over an inline style, so an
 * `!important` `pointer-events` rule in a sheet the page holds is applied here.
 */
function hitTestable(element: Element): boolean {
  const forced = Array.from(document.querySelectorAll('style')).find((sheet) =>
    /pointer-events:\s*auto\s*!important/.test(sheet.textContent ?? ''),
  );
  if (forced !== undefined) {
    return true;
  }
  for (
    let node: Element | null = element;
    node !== null;
    node = node.parentElement
  ) {
    const value = getComputedStyle(node).pointerEvents;
    if (value === 'none') {
      return false;
    }
    if (value === 'auto') {
      return true;
    }
  }
  return true;
}

function stackAt(x: number): Element[] {
  const text = placed[Math.floor(x / 10)];
  const element = text?.parentElement;
  if (
    text === undefined ||
    element === undefined ||
    element === null ||
    unhit(text)
  ) {
    return [];
  }
  const ancestors: Element[] = [];
  for (
    let node = element.parentElement;
    node !== null;
    node = node.parentElement
  ) {
    ancestors.push(node);
  }
  const overlays = Array.from(document.body.querySelectorAll('*')).filter(
    (box) =>
      !box.contains(text) &&
      box.parentElement?.contains(text) === true &&
      getComputedStyle(box).position === 'absolute',
  );
  return [element, ...overlays, ...ancestors].filter(hitTestable);
}

beforeEach(() => {
  placed.length = 0;
  unplaced = () => false;
  unhit = () => false;
  Object.defineProperty(Range.prototype, 'getClientRects', {
    configurable: true,
    value(this: Range) {
      const text = this.startContainer;
      if (unplaced(text)) {
        return [];
      }
      const at = placed.includes(text)
        ? placed.indexOf(text)
        : placed.push(text) - 1;
      return [{ left: at * 10, top: 0, width: 10, height: 10 }];
    },
  });
  Object.defineProperty(document, 'elementsFromPoint', {
    configurable: true,
    value: stackAt,
  });
});

afterEach(() => {
  document.body.removeAttribute('style');
  document.body.innerHTML = '';
  Reflect.deleteProperty(Range.prototype, 'getClientRects');
  Reflect.deleteProperty(document, 'elementsFromPoint');
  document.head.innerHTML = '';
  vi.restoreAllMocks();
});

describe('scanContrast', () => {
  it('finds the dark theme’s inherited light text on a white panel the page drew', () => {
    page(
      '<p>Ready for review</p><g-custom label="Totals"><div style="background: #ffffff"><p>Quarterly totals</p></div></g-custom>',
      'color: #ededed; background: transparent',
    );

    const scan = scanContrast(document, DARK_GROUND, 3, 40);

    expect(scan).toEqual({
      findings: [
        {
          text: 'Quarterly totals',
          color: '#ededed',
          ground: '#ffffff',
          ratio: 1.17,
          where: '<p> in <g-custom label="Totals">',
        },
      ],
      more: 0,
      unscored: { count: 0, examples: [] },
    });
  });

  it('finds nothing in the same page drawn in the light theme', () => {
    page(
      '<p>Ready for review</p><g-custom label="Totals"><div style="background: #ffffff"><p>Quarterly totals</p></div></g-custom>',
      'color: #1a1a1a; background: transparent',
    );

    expect(scanContrast(document, LIGHT_GROUND, 3, 40)).toEqual({
      findings: [],
      more: 0,
      unscored: { count: 0, examples: [] },
    });
  });

  it('lays a translucent panel over the app’s ground before it measures', () => {
    page(
      '<div style="background: rgba(255, 255, 255, 0.9)"><span>Faint</span></div>',
      'color: #ededed',
    );

    const [finding] = scanContrast(document, DARK_GROUND, 3, 40).findings;

    expect(finding?.ground).toBe('#e7e7e7');
    expect(finding?.ratio).toBeLessThan(1.1);
  });

  it('leaves out a text over a background image, where no one colour is behind it', () => {
    page(
      '<div style="background-color: #ffffff; background-image: linear-gradient(#000, #fff)"><span>Banner</span></div>',
      'color: #ededed',
    );

    expect(scanContrast(document, DARK_GROUND, 3, 40).findings).toEqual([]);
  });

  it('leaves out text drawn in no colour, which nobody is meant to read', () => {
    page(
      '<div style="background: #ffffff"><span style="color: transparent">spacer</span></div>',
      'color: #ededed',
    );

    expect(scanContrast(document, DARK_GROUND, 3, 40).findings).toEqual([]);
  });

  it('finds visible text faded nearly away by its CSS opacity', () => {
    page(
      '<div style="background: #ffffff"><p style="opacity: 0.03">Faded note</p></div>',
      'color: #111111',
    );

    const [finding] = scanContrast(document, LIGHT_GROUND, 3, 40).findings;

    expect(finding).toMatchObject({ text: 'Faded note', ground: '#ffffff' });
    expect(finding?.ratio).toBeLessThan(1.1);
  });

  it('fades the text by an ancestor’s opacity too', () => {
    page(
      '<div style="background: #ffffff"><section style="opacity: 0.1"><span>Ghost</span></section></div>',
      'color: #111111',
    );

    expect(
      scanContrast(document, LIGHT_GROUND, 3, 40).findings.map(
        (finding) => finding.text,
      ),
    ).toEqual(['Ghost']);
  });

  it('measures a faded panel against what shows through it', () => {
    page(
      '<div style="opacity: 0.5"><div style="background: #ffffff; color: #ffffff"><span>Panel</span></div></div>',
      'color: #ededed',
    );

    const [finding] = scanContrast(document, DARK_GROUND, 3, 40).findings;

    expect(finding).toMatchObject({ color: '#868686', ground: '#868686' });
  });

  // Measured on the preview's own PNG of this page: the panel's pixels #737373,
  // the strokes' centres #ffffff, 4.74:1.
  const RENDERED_GROUPED_PANEL = {
    ground: '#737373',
    text: '#ffffff',
    ratio: 4.74,
  };

  it('blends a translucent panel and the text on it as one group, as the frame paints them', () => {
    page(
      '<div style="background: #ffffff"><div style="background: #000000; opacity: 0.55; color: #ffffff"><p>Readable on the faded panel</p></div></div>',
      'color: #111111',
    );

    expect(scanContrast(document, LIGHT_GROUND, 3, 40).findings).toEqual([]);
    const [measured] = scanContrast(document, LIGHT_GROUND, 21, 40).findings;
    expect(measured).toMatchObject({
      text: 'Readable on the faded panel',
      color: RENDERED_GROUPED_PANEL.text,
      ground: RENDERED_GROUPED_PANEL.ground,
    });
    expect(
      Math.abs((measured?.ratio ?? 0) - RENDERED_GROUPED_PANEL.ratio),
    ).toBeLessThanOrEqual(0.3);
  });

  it('nests translucent groups inside each other', () => {
    page(
      '<div style="background: #000000; opacity: 0.5"><div style="background: #ffffff; opacity: 0.5; color: #000000"><span>Nested</span></div></div>',
      'color: #111111',
    );

    const [finding] = scanContrast(document, LIGHT_GROUND, 3, 40).findings;

    expect(finding).toMatchObject({ color: '#808080', ground: '#bfbfbf' });
    expect(finding?.ratio).toBeCloseTo(2.15, 1);
  });

  it('leaves out text at opacity 0, which nobody is meant to read', () => {
    page(
      '<div style="background: #ffffff"><span style="opacity: 0">hidden</span></div>',
      'color: #ededed',
    );

    expect(scanContrast(document, DARK_GROUND, 3, 40).findings).toEqual([]);
  });

  const HERO_UNDER = {
    picture:
      '<img alt="" src="data:image/png;base64,AA==" style="position:absolute;inset:0;width:100%;height:100%">',
    overlay: '<div style="position:absolute;inset:0;background:#000000"></div>',
  };

  it.each(Object.entries(HERO_UNDER))(
    'leaves out white text over a dark %s laid over a white panel, which the frame draws readable',
    (_, under) => {
      page(
        `<g-custom label="Hero"><div style="position:relative;background:#ffffff">${under}<span style="position:relative;color:#ffffff">Launch day</span></div></g-custom>`,
        'color: #111111',
      );

      expect(scanContrast(document, LIGHT_GROUND, 3, 40)).toMatchObject({
        findings: [],
        unscored: {
          count: 1,
          examples: [
            { text: 'Launch day', why: 'over a picture or another box' },
          ],
        },
      });
      expect(scanContrast(document, DARK_GROUND, 3, 40).findings).toEqual([]);
    },
  );

  it('still measures a text whose panel holds a positioned box elsewhere, not under it', () => {
    page(
      '<div style="position:relative;background:#ffffff"><div><img alt="" src="data:image/png;base64,AA==" style="position:absolute;inset:0"></div><p style="color:#f5f5f5">Caption</p></div>',
    );

    expect(
      scanContrast(document, LIGHT_GROUND, 3, 40).findings.map(
        (finding) => finding.text,
      ),
    ).toEqual(['Caption']);
  });

  it.each([
    ['has no line box', (text: Node) => (unplaced = (at) => at === text)],
    ['hit-tests to nothing', (text: Node) => (unhit = (at) => at === text)],
  ])('leaves out a text that %s in the frame', (_, lose) => {
    page(
      '<div style="background:#ffffff"><p style="color:#f5f5f5">Off the page</p><p style="color:#f5f5f5">Placed</p></div>',
    );
    const lost = document.querySelector('p')?.firstChild;
    if (lost === null || lost === undefined) {
      throw new Error('the page has no text');
    }
    lose(lost);

    expect(
      scanContrast(document, LIGHT_GROUND, 3, 40).findings.map(
        (finding) => finding.text,
      ),
    ).toEqual(['Placed']);
  });

  const REPAINTED = {
    'mix-blend-mode on the text':
      '<section style="background:#ffffff"><span style="color:#ffffff;mix-blend-mode:difference">Blend</span></section>',
    'a filter on the text':
      '<section style="background:#ffffff"><span style="color:#f0f0f0;filter:invert(1)">Invert</span></section>',
    'a filter on a box around it':
      '<section style="background:#ffffff;filter:invert(1)"><p><span style="color:#f0f0f0">Around</span></p></section>',
    'a backdrop-filter on a box around it':
      '<div style="background:#000000"><section style="backdrop-filter:invert(1);color:#000000">Backdrop</section></div>',
  };

  it.each(Object.entries(REPAINTED))(
    'leaves out a text that %s recolours, which no colour sum can follow, and counts it',
    (_, html) => {
      page(html, 'color: #111111');

      expect(scanContrast(document, LIGHT_GROUND, 3, 40)).toMatchObject({
        findings: [],
        unscored: {
          count: 1,
          examples: [{ why: 'recoloured by a filter or blend mode' }],
        },
      });
    },
  );

  it.each([
    [
      'a drop shadow on its panel',
      '<section style="background:white;filter:drop-shadow(0 2px 6px rgba(0,0,0,.25))"><strong>Inherited on a shadowed panel</strong></section>',
    ],
    [
      'a blurred backdrop behind its glass panel',
      '<div style="background:#ffffff"><section style="background:rgba(255,255,255,.8);backdrop-filter:blur(8px)"><strong>Inherited on glass</strong></section></div>',
    ],
  ])(
    'still finds the dark theme’s inherited light text on a white panel with %s, which keeps the colours',
    (_, html) => {
      page(html, 'color: #ededed');

      expect(scanContrast(document, DARK_GROUND, 3, 40)).toMatchObject({
        findings: [{ color: '#ededed', ratio: 1.17 }],
        unscored: { count: 0 },
      });
    },
  );

  it('leaves out white text over a dark ::before layer its section draws over a white ground, which the frame draws readable', () => {
    page(
      '<g-custom label="Hero"><section class="hero" style="position:relative;background:#ffffff"><span style="position:relative;color:#ffffff">Launch day</span></section></g-custom>',
      'color: #111111',
    );
    const hero = document.querySelector('.hero');
    const own = window.getComputedStyle.bind(window);
    vi.spyOn(window, 'getComputedStyle').mockImplementation(
      (element, pseudo) =>
        element === hero && pseudo === '::before'
          ? ({
              content: '""',
              position: 'absolute',
              backgroundColor: 'rgb(0, 0, 0)',
              backgroundImage: 'none',
            } as CSSStyleDeclaration)
          : own(element, pseudo),
    );

    expect(scanContrast(document, LIGHT_GROUND, 3, 40)).toMatchObject({
      findings: [],
      unscored: {
        count: 1,
        examples: [
          { text: 'Launch day', why: 'over a ::before or ::after layer' },
        ],
      },
    });
  });

  it('scores a text that pointer-events: none takes out of the hit test, as it is drawn all the same', () => {
    page(
      '<section style="background:#ffffff"><p style="color:#f5f5f5;pointer-events:none">Faint and unclickable</p></section>',
    );

    expect(
      scanContrast(document, LIGHT_GROUND, 3, 40).findings.map(
        (finding) => finding.text,
      ),
    ).toEqual(['Faint and unclickable']);
    expect(document.querySelector('style')).toBeNull();
  });

  it('leaves out white text over a dark overlay that pointer-events: none takes out of the hit test', () => {
    page(
      '<div style="position:relative;background:#ffffff"><div style="position:absolute;inset:0;background:#000000;pointer-events:none"></div><span style="position:relative;color:#ffffff">Launch day</span></div>',
    );

    expect(scanContrast(document, LIGHT_GROUND, 3, 40)).toMatchObject({
      findings: [],
      unscored: { count: 1 },
    });
  });

  it('counts every unscored text and gives one example per reason', () => {
    page(
      '<div style="position:relative;background:#ffffff"><img alt="" src="data:image/png;base64,AA==" style="position:absolute;inset:0"><span style="position:relative;color:#ffffff">Hero one</span><span style="position:relative;color:#ffffff">Hero two</span></div>' +
        '<div style="background-image:linear-gradient(#000,#fff)"><p>Banner</p></div>' +
        '<section style="background:#ffffff;filter:invert(1)"><p style="color:#f0f0f0">Inverted</p></section>',
      'color: #111111',
    );

    expect(scanContrast(document, LIGHT_GROUND, 3, 40).unscored).toEqual({
      count: 4,
      examples: [
        { text: 'Hero one', why: 'over a picture or another box' },
        { text: 'Banner', why: 'over a background image or gradient' },
        { text: 'Inverted', why: 'recoloured by a filter or blend mode' },
      ],
    });
  });

  it('lists the worst first and counts the rest past the cap', () => {
    page(
      '<p style="color: #555555">grey</p><p style="color: #0e0e0e">nearly black</p><p style="color: #333333">dim</p>',
    );

    const scan = scanContrast(document, DARK_GROUND, 3, 2);

    expect(scan.findings.map((finding) => finding.text)).toEqual([
      'nearly black',
      'dim',
    ]);
    expect(scan.more).toBe(1);
  });
});

describe('contrastScanScript', () => {
  it('runs as one self-contained script inside the page', () => {
    page(
      '<div style="background: #fff"><b>Inherited</b></div>',
      'color: #ededed',
    );

    const run = new Function(
      `return ${contrastScanScript(DARK_GROUND, 3, 40)};`,
    ) as () => unknown;

    expect(run()).toMatchObject({
      findings: [{ text: 'Inherited', ground: '#ffffff' }],
    });
  });
});
