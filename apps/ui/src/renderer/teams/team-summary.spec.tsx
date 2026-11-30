// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { TeamSummary, UNMEASURED_FIGURES } from './team-summary';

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

const PEOPLE = [{ key: 'ada', name: 'Ada' }];

function draw(
  props: Partial<React.ComponentProps<typeof TeamSummary>> = {},
): void {
  act(() => {
    root.render(
      <TeamSummary
        people={PEOPLE}
        memberCount={4}
        stageCount={7}
        figures={UNMEASURED_FIGURES}
        defaultFor={['Atlas']}
        {...props}
      />,
    );
  });
}

function figures(): string[] {
  return [...container.querySelectorAll('[data-slot="team-figure"]')].map(
    (figure) => figure.textContent ?? '',
  );
}

describe('TeamSummary', () => {
  it('keeps a dash in the slot of every figure nothing has measured yet', () => {
    draw();
    expect(figures()).toEqual([
      '4 members',
      '7 stages',
      '— runs',
      '— spent',
      '— worked',
    ]);
  });

  it('names the project the team is the default for, and counts the rest', () => {
    draw({ defaultFor: ['Atlas', 'Ops', 'Web'] });
    expect(
      container.querySelector('[data-slot="team-default-for"]')?.textContent,
    ).toBe('default for Atlas +2');
  });

  it('reserves the default slot while nothing has been read, and omits it when there is none', () => {
    draw({ defaultFor: null });
    expect(
      container.querySelector('[data-slot="team-default-for"]')?.textContent,
    ).toBe('default for —');
    draw({ defaultFor: [] });
    expect(
      container.querySelector('[data-slot="team-default-for"]'),
    ).toBeNull();
  });

  it('draws the desktop setup pill and the phone banner, each in its own place', () => {
    draw({
      warning: <button type="button">2 needs setup</button>,
      banner: <p>Ada · Not signed in</p>,
    });
    expect(container.textContent).toContain('2 needs setup');
    expect(container.textContent).toContain('Ada · Not signed in');
  });
});
