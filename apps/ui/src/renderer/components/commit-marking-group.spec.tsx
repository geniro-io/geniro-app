// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { CommitAttributionMode } from '../../shared/commit-identity';
import { stubPhoneViewport } from '../__tests__/phone-viewport';
import {
  type CommitMarkingChoice,
  CommitMarkingGroup,
  type CommitMarkingInheritsFrom,
  ownCommitMarking,
} from './commit-marking-group';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

function render(
  value: CommitMarkingChoice,
  appMode: CommitAttributionMode | null,
  onChange: (next: CommitMarkingChoice) => void,
  inheritsFrom: CommitMarkingInheritsFrom = 'app',
): void {
  act(() => {
    root.render(
      <CommitMarkingGroup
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
  vi.unstubAllGlobals();
});

describe('ownCommitMarking', () => {
  it('stores a mode as itself and Inherit as no value of the scope’s own, Off included', () => {
    expect(ownCommitMarking('off')).toBe('off');
    expect(ownCommitMarking('coauthor')).toBe('coauthor');
    expect(ownCommitMarking('author')).toBe('author');
    expect(ownCommitMarking('inherit')).toBeNull();
  });
});

describe('CommitMarkingGroup', () => {
  it('offers Inherit, Off, Co-author and Author, with Inherit pressed when the scope has no choice', () => {
    render('inherit', 'coauthor', () => undefined);

    expect(
      [
        ...container.querySelectorAll('[data-slot="segmented-control"] button'),
      ].map((button) => button.textContent),
    ).toEqual(['Inherit', 'Off', 'Co-author', 'Author']);
    expect(option('Inherit').getAttribute('aria-pressed')).toBe('true');
  });

  it('presses the scope’s own mode and words what it does', () => {
    render('coauthor', 'off', () => undefined);

    expect(option('Co-author').getAttribute('aria-pressed')).toBe('true');
    expect(option('Inherit').getAttribute('aria-pressed')).toBe('false');
    expect(container.textContent).toContain(
      'You stay the author; each commit gets a Co-authored-by line naming the member.',
    );
  });

  it('names what Inherit resolves to on a team, and on a project', () => {
    render('inherit', 'author', () => undefined, 'app');
    expect(container.textContent).toContain(
      'Inherit — Author, from the app setting.',
    );

    render('inherit', 'off', () => undefined, 'team');
    expect(container.textContent).toContain(
      'Inherit — each team’s choice, else Off from the app setting.',
    );
  });

  it('says only what Inherit follows until the app setting is read', () => {
    render('inherit', null, () => undefined, 'app');
    expect(container.textContent).toContain('Inherit — the app setting.');
    expect(container.textContent).not.toContain('null');
  });

  it('hands the picked choice to its caller once, and nothing for the one already pressed', () => {
    const onChange = vi.fn();
    render('inherit', 'coauthor', onChange);

    act(() => option('Inherit').click());
    expect(onChange).not.toHaveBeenCalled();

    act(() => option('Off').click());
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('off');
  });

  it('keeps Off a choice of its own, never a way back to inheriting', () => {
    const onChange = vi.fn();
    render('off', 'coauthor', onChange);

    act(() => option('Inherit').click());

    expect(onChange).toHaveBeenCalledWith('inherit');
    expect(ownCommitMarking('off')).not.toBeNull();
  });

  it('draws the choices full width on a phone', () => {
    stubPhoneViewport();
    render('inherit', 'coauthor', () => undefined);

    expect(
      container.querySelector('[data-slot="segmented-control"]')?.className,
    ).toContain('w-full');
  });
});
