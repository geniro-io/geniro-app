// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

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
 * then the ancestors.
 */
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
  return [element, ...overlays, ...ancestors];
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

      expect(scanContrast(document, LIGHT_GROUND, 3, 40).findings).toEqual([]);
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
    'leaves out a text that %s repaints, which no colour sum can follow',
    (_, html) => {
      page(html, 'color: #111111');

      expect(scanContrast(document, LIGHT_GROUND, 3, 40).findings).toEqual([]);
    },
  );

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
