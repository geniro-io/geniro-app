// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { rowTextReleasesFocusOf } from '../../__tests__/row-text-focus';
import { ROW_TEXT_PRESS_CLASS, RowText } from './row';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('RowText', () => {
  it('stops clipping while a press directly inside it holds keyboard focus', () => {
    act(() =>
      root.render(
        <RowText>
          <button type="button" className={ROW_TEXT_PRESS_CLASS}>
            Open
          </button>
        </RowText>,
      ),
    );
    const press = container.querySelector('button') as HTMLButtonElement;
    const rowText = container.querySelector(
      '[data-slot="row-text"]',
    ) as Element;
    expect(rowTextReleasesFocusOf(rowText, press)).toBe(true);
  });

  it('stops clipping while a press wrapped in another element holds keyboard focus', () => {
    act(() =>
      root.render(
        <RowText>
          <span>
            <button type="button">Open</button>
          </span>
        </RowText>,
      ),
    );
    const press = container.querySelector('button') as HTMLButtonElement;
    const rowText = container.querySelector(
      '[data-slot="row-text"]',
    ) as Element;
    expect(rowTextReleasesFocusOf(rowText, press)).toBe(true);
  });

  it('keeps clipping its words when nothing inside it is a press', () => {
    act(() =>
      root.render(
        <RowText>
          <span>words</span>
        </RowText>,
      ),
    );
    const rowText = container.querySelector(
      '[data-slot="row-text"]',
    ) as Element;
    expect(rowText.className).toContain('truncate');
    expect(rowTextReleasesFocusOf(rowText, rowText)).toBe(false);
  });
});
