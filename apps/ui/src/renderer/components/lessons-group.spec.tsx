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
  it('presses Inherit when the scope has no choice of its own', () => {
    render('inherit', 'auto', () => undefined);

    expect(option('Inherit').getAttribute('aria-pressed')).toBe('true');
    expect(option('On').getAttribute('aria-pressed')).toBe('false');
  });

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

  it('says what inherit resolves to from the app setting while it is On', () => {
    render('inherit', 'auto', () => undefined);

    expect(container.textContent).toContain(
      'Inherit — on, from the app setting.',
    );
  });

  it('says a team inherits the project’s choice before the app setting', () => {
    render('inherit', 'auto', () => undefined, 'project');

    expect(container.textContent).toContain(
      'Inherit — the project’s choice, else on from the app setting.',
    );
  });

  it('explains what a lesson is behind the row’s "?"', () => {
    render('inherit', 'auto', () => undefined);

    expect(
      container.querySelector(
        '[aria-label="About Offer a reflection on what went wrong"]',
      ),
    ).not.toBeNull();
  });

  it('says why the choice is locked, in place of the inherit line, while the app setting is Off', () => {
    render('inherit', 'off', () => undefined);

    expect(container.textContent).not.toContain(
      'Inherit — off, from the app setting.',
    );
    expect(container.textContent).toContain(
      'Off in Settings → Memory — turn it on there first',
    );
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
