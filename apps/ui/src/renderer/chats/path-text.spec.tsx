// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PathText } from './path-text';
import { ToolBodyView } from './tool-body-view';

vi.mock('../components/text-width', () => ({
  textWidth: (text: string) => text.length * 10,
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const path =
  '/Users/dev/acme/apps/web/src/features/case-workflow/widgets/case-phase-panel/index.ts';

let container: HTMLDivElement;
let root: Root;
let width = 0;

beforeEach(() => {
  width = 450;
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get: () => width,
  });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
});

const drawn = (): HTMLElement | null =>
  container.querySelector('[data-slot="path-text"]');

describe('PathText', () => {
  it('draws a path cut from its start to its width, and is sized by the whole text', () => {
    act(() => root.render(<PathText text={`Read \`${path}\``} />));

    expect(drawn()?.textContent).toBe(
      'Read `…/widgets/case-phase-panel/index.ts`',
    );
    expect(drawn()?.getAttribute('data-full')).toBe(`Read \`${path}\``);
    expect(drawn()?.className.split(' ')).toContain(
      'before:content-[attr(data-full)]',
    );
  });

  it('draws the whole text while nothing has measured it', () => {
    width = 0;
    act(() => root.render(<PathText text={path} />));

    expect(drawn()?.textContent).toBe(path);
  });

});
