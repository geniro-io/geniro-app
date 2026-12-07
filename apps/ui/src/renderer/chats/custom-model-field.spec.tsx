// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';

import { CustomModelField } from './custom-model-field';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  container?.remove();
  root = null;
  container = null;
});

function paint(hidden: boolean, focusOnShow: boolean): void {
  if (container === null) {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  }
  act(() => {
    root!.render(
      <CustomModelField
        value={null}
        hidden={hidden}
        focusOnShow={focusOnShow}
        pending={null}
        onChange={() => undefined}
      />,
    );
  });
}

const input = (): HTMLInputElement | null =>
  document.querySelector<HTMLInputElement>('[aria-label="Custom model id"]');

describe('CustomModelField', () => {
  it('takes the focus when it appears because the user picked Custom…', () => {
    paint(true, false);
    paint(false, true);

    expect(input()).not.toBeNull();
    expect(document.activeElement).toBe(input());
  });

  it('leaves the focus alone when it is shown for a model already saved', () => {
    paint(false, false);

    expect(input()).not.toBeNull();
    expect(document.activeElement).not.toBe(input());
  });
});
