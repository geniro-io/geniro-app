// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { CommitAttributionMode } from '../../shared/commit-identity';
import {
  type CommitMarkingChoice,
  type CommitMarkingInheritsFrom,
  CommitMarkingRow,
  ownCommitMarking,
} from './commit-marking-row';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

function render(
  value: CommitMarkingChoice,
  inherited: CommitAttributionMode | null,
  onChange: (next: CommitMarkingChoice) => void,
  inheritsFrom: CommitMarkingInheritsFrom = 'app',
): void {
  act(() => {
    root.render(
      <CommitMarkingRow
        value={value}
        inherited={inherited}
        inheritsFrom={inheritsFrom}
        onChange={onChange}
      />,
    );
  });
}

function pick(label: string): void {
  act(() =>
    container.querySelector<HTMLElement>('[data-menu-trigger]')!.click(),
  );
  const found = [
    ...document.body.querySelectorAll<HTMLElement>('[role="option"]'),
  ].find((row) => row.textContent?.startsWith(label));
  act(() => found!.click());
}

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe('ownCommitMarking', () => {
  it('stores a mode as itself and the inherited choice as no value of the scope’s own, Off included', () => {
    expect(ownCommitMarking('off')).toBe('off');
    expect(ownCommitMarking('coauthor')).toBe('coauthor');
    expect(ownCommitMarking('author')).toBe('author');
    expect(ownCommitMarking('inherit')).toBeNull();
  });
});

describe('CommitMarkingRow', () => {
  it('names on the row where an inherited value comes from and what it is', () => {
    render('inherit', 'author', () => undefined);
    expect(container.textContent).toBe(
      'Sign agents’ commitsSame as Settings · Author',
    );
  });

  it('hands the picked choice to its caller once, and nothing for the one already pressed', () => {
    const onChange = vi.fn();
    render('inherit', 'coauthor', onChange);

    pick('Same as Settings');
    expect(onChange).not.toHaveBeenCalled();

    pick('Off');
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('off');
  });

  it('keeps Off a choice of its own, never a way back to inheriting', () => {
    const onChange = vi.fn();
    render('off', 'coauthor', onChange);

    pick('Same as Settings');

    expect(onChange).toHaveBeenCalledWith('inherit');
    expect(ownCommitMarking('off')).not.toBeNull();
  });
});
