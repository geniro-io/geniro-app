// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { stubPhoneViewport } from '../__tests__/phone-viewport';
import {
  type TeamFigures,
  TeamSummary,
  UNMEASURED_FIGURES,
} from './team-summary';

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
  vi.unstubAllGlobals();
});

/** A team with more runs, money and hours than a phone line holds written out. */
const BUSY: TeamFigures = {
  runs: 1_284,
  costUsd: 12_345.67,
  workedMs: 512 * 3_600_000 + 40 * 60_000,
};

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

  it('writes the measured figures out in full on a desktop', () => {
    draw({ figures: BUSY });
    expect(figures().slice(2)).toEqual([
      '1,284 runs',
      '$12,345.67 spent',
      '21d 9h worked',
    ]);
  });

  it('writes them short and without the words on a phone, so the line is not cut off', () => {
    stubPhoneViewport();
    draw({ figures: BUSY });
    expect(figures().slice(2)).toEqual(['1.3k runs', '$12.3k', '21d 9h']);
  });

  it('keeps the word beside a dash on a phone, where nothing says what it stands for', () => {
    stubPhoneViewport();
    draw();
    expect(figures().slice(2)).toEqual(['— runs', '— spent', '— worked']);
  });

  it.each([
    ['a desktop', false, 6, '+3'],
    ['a phone', true, 3, '+6'],
  ])(
    'shows the team’s faces on %s and counts the rest',
    (_at, phone, faces, rest) => {
      if (phone) {
        stubPhoneViewport();
      }
      draw({
        memberCount: 9,
        people: Array.from({ length: 9 }, (_, at) => ({
          key: `m${at}`,
          name: `Member ${at}`,
        })),
      });
      const stack = container.querySelector('[data-slot="avatar-stack"]')!;
      expect(stack.children).toHaveLength(faces + 1);
      expect(
        stack.querySelector('[data-slot="avatar-stack-rest"]')?.textContent,
      ).toBe(rest);
    },
  );

  it('leaves figures under a thousand as they are on a phone', () => {
    stubPhoneViewport();
    draw({
      figures: { runs: 312, costUsd: 42.1, workedMs: 90_000 },
    });
    expect(figures().slice(2)).toEqual(['312 runs', '$42.10', '2m']);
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
