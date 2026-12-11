// @vitest-environment jsdom
import * as React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { stubTopLayer } from '../__tests__/stub-top-layer';
import {
  browserViewsSteppedAside,
  COVERING_ATTRIBUTE,
  holdShownView,
} from './browser-occlusion';
import { BottomSheet } from './ui/bottom-sheet';
import { Menu } from './ui/menu';
import { Popover } from './ui/popover';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let releaseView: (() => void) | null = null;
let topLayer: ReturnType<typeof stubTopLayer> | null = null;

function render(element: React.ReactElement): void {
  const container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(element);
  });
}

beforeEach(() => {
  topLayer = stubTopLayer();
  releaseView = holdShownView();
});

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  root = null;
  releaseView?.();
  releaseView = null;
  browserViewsSteppedAside();
  topLayer?.restore();
  document.body.replaceChildren();
});

const covering = (): boolean =>
  document.documentElement.hasAttribute(COVERING_ATTRIBUTE);

const OVERLAYS: [string, () => React.ReactElement][] = [
  [
    'menu',
    () => (
      <Menu
        open
        groups={[{ items: [{ value: 'a', label: 'Reload' }] }]}
        onSelect={() => undefined}
        onClose={() => undefined}
      />
    ),
  ],
  [
    'popover',
    () => (
      <Popover open onClose={() => undefined} label="panel">
        body
      </Popover>
    ),
  ],
  [
    'bottom sheet',
    () => (
      <BottomSheet open onClose={() => undefined} title="Sort">
        <p>Body</p>
      </BottomSheet>
    ),
  ],
];

describe('an overlay opening over a shown browser page', () => {
  it.each(OVERLAYS)(
    'keeps the %s unseen until the page steps aside',
    (_name, overlay) => {
      render(overlay());

      expect(covering()).toBe(true);
      expect(document.querySelector('[data-covers-browser]')).not.toBeNull();

      act(() => {
        browserViewsSteppedAside();
      });

      expect(covering()).toBe(false);
    },
  );
});
