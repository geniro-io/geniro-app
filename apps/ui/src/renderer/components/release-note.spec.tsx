// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ReleaseNote } from './release-note';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const BUNDLED =
  'file:///Applications/Geniro%20(1).app/Contents/Resources/app.asar/out/renderer/assets/row-1a2b.png';

function render(markdown: string, images: string[]): void {
  act(() => root.render(<ReleaseNote markdown={markdown} images={images} />));
}

describe('ReleaseNote', () => {
  it('draws a bundled picture a packaged build serves as file:', () => {
    render(`Text\n\n![The row](<${BUNDLED}>)`, [BUNDLED]);

    expect(
      container
        .querySelector('[data-slot="release-note-image"]')
        ?.getAttribute('src'),
    ).toBe(BUNDLED);
  });

  it('draws the caption, never the file, for a file: address the bundle did not carry', () => {
    render('![Secret](file:///etc/hosts.png)', [BUNDLED]);

    expect(container.querySelector('img')).toBeNull();
    expect(
      container.querySelector('[data-slot="release-note-missing-image"]')
        ?.textContent,
    ).toBe('Secret');
  });

  it('draws a bundled picture served over http, as on a stand or a paired phone', () => {
    render('![Row](./assets/row-1a2b.png)', ['./assets/row-1a2b.png']);

    expect(
      container
        .querySelector('[data-slot="release-note-image"]')
        ?.getAttribute('src'),
    ).toBe('./assets/row-1a2b.png');
  });
});
