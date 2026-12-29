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
  onChange: (next: LessonsChoice) => void = () => undefined,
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

const row = (): HTMLButtonElement => container.querySelector('button')!;

function pick(label: string): void {
  act(() => row().click());
  const option = [
    ...document.body.querySelectorAll<HTMLElement>('[role="option"]'),
  ].find((entry) => entry.textContent?.startsWith(label));
  act(() => option!.click());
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
  it('stores On and Off as themselves and the inherited choice as no value of the scope’s own', () => {
    expect(ownLessonsValue('on')).toBe('on');
    expect(ownLessonsValue('off')).toBe('off');
    expect(ownLessonsValue('inherit')).toBeNull();
  });
});

describe('LessonsRow', () => {
  it('names where an inherited value comes from, with the value once it is known', () => {
    render('inherit', 'auto');
    expect(container.textContent).toContain('Same as Settings · On');

    render('inherit', null);
    expect(container.textContent).toContain('Same as Settings');
    expect(container.textContent).not.toContain('On');

    render('inherit', 'auto', undefined, 'project');
    expect(container.textContent).toContain('Same as project');
  });

  it('hands the picked choice over once, and nothing for the one already set', () => {
    const onChange = vi.fn();
    render('inherit', 'auto', onChange);

    pick('Same as Settings');
    expect(onChange).not.toHaveBeenCalled();
    pick('Off');
    expect(onChange).toHaveBeenCalledExactlyOnceWith('off');
  });

  it('is locked while the app setting is Off, whatever the scope chose', () => {
    render('on', 'off');

    expect(container.textContent).toContain('Off in Settings');
    expect(row().disabled).toBe(true);
  });
});
