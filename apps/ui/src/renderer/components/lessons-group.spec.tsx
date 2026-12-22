// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { LessonsMode } from '../../shared/contracts';
import {
  type LessonsChoice,
  LessonsGroup,
  type LessonsInheritsFrom,
  ownLessonsValue,
} from './lessons-group';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

function render(
  value: LessonsChoice,
  appMode: LessonsMode | null,
  onChange: (next: LessonsChoice) => void,
  inheritsFrom: LessonsInheritsFrom = 'app',
): void {
  act(() => {
    root.render(
      <LessonsGroup
        value={value}
        appMode={appMode}
        inheritsFrom={inheritsFrom}
        onChange={onChange}
      />,
    );
  });
}

function option(label: string): HTMLButtonElement {
  const found = [
    ...container.querySelectorAll<HTMLButtonElement>(
      '[data-slot="segmented-control"] button',
    ),
  ].find((button) => button.textContent === label);
  if (found === undefined) {
    throw new Error(`no option ${label}`);
  }
  return found;
}

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('ownLessonsValue', () => {
  it('stores On and Off as themselves and Inherit as no value of the scope’s own', () => {
    expect(ownLessonsValue('on')).toBe('on');
    expect(ownLessonsValue('off')).toBe('off');
    expect(ownLessonsValue('inherit')).toBeNull();
  });
});

describe('LessonsGroup', () => {
  it('presses the scope’s own value when it has one', () => {
    render('off', 'auto', () => undefined);

    expect(option('Off').getAttribute('aria-pressed')).toBe('true');
    expect(option('Inherit').getAttribute('aria-pressed')).toBe('false');
  });

  it('hands the picked choice to its caller once, and nothing for the one already pressed', () => {
    const onChange = vi.fn();
    render('inherit', 'auto', onChange);

    act(() => option('Inherit').click());
    expect(onChange).not.toHaveBeenCalled();
    act(() => option('On').click());
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('on');
  });

  it('locks the choice and saves nothing while the app setting is Off', () => {
    const onChange = vi.fn();
    render('on', 'off', onChange);

    expect(option('Off').disabled).toBe(true);
    act(() => option('Off').click());
    expect(onChange).not.toHaveBeenCalled();
    expect(container.textContent).toContain(
      'Off in Settings → Memory — turn it on there first',
    );
  });
});
