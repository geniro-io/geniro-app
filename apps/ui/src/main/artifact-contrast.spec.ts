// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';

import { contrastScanScript, scanContrast } from './artifact-contrast';

const DARK_GROUND: [number, number, number] = [13, 13, 13];
const LIGHT_GROUND: [number, number, number] = [255, 255, 255];

function page(html: string, bodyStyle = ''): void {
  document.body.setAttribute('style', bodyStyle);
  document.body.innerHTML = html;
}

afterEach(() => {
  document.body.removeAttribute('style');
  document.body.innerHTML = '';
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
