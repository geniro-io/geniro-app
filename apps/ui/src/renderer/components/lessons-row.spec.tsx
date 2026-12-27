// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { LessonsMode } from '../../shared/contracts';
import {
  type LessonsChoice,
  type LessonsInheritsFrom,
  LessonsRow,
  ownLessonsValue,
} from './lessons-row';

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
      <LessonsRow
        value={value}
        appMode={appMode}
        inheritsFrom={inheritsFrom}
        onChange={onChange}
      />,
    );
  });
}

function row(): HTMLButtonElement {
  return container.querySelector<HTMLButtonElement>('[role="combobox"]')!;
}

function pick(label: string): void {
  act(() => row().click());
  act(() =>
    [...document.querySelectorAll<HTMLElement>('[role="option"]')]
      .find((option) => option.textContent?.startsWith(label))!
      .click(),
  );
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

describe('LessonsRow', () => {
  it('states its own value, or where an inherited one comes from', () => {
    render('off', 'auto', () => undefined);
    expect(row().textContent).toBe('Learn from finished chatsOff');

    render('inherit', 'auto', () => undefined);
    expect(row().textContent).toBe('Learn from finished chatsOn');

    render('inherit', 'auto', () => undefined, 'project');
    expect(row().textContent).toBe('Learn from finished chatsAs the project');
  });

  it('hands the picked choice to its caller once, and nothing for the one already picked', () => {
    const onChange = vi.fn();
    render('inherit', 'auto', onChange);

    pick('Inherit');
    expect(onChange).not.toHaveBeenCalled();
    pick('On');
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('on');
  });

  it('locks the choice while the app setting is Off, and says so', () => {
    render('on', 'off', () => undefined);

    expect(row().disabled).toBe(true);
    expect(row().textContent).toContain('Off in Settings');
  });
});
