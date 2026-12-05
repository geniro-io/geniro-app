// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { GROUP_COLOR_LABEL } from '../chats/run-group';
import { coachTarget } from './practice-coach';

const BOX = { width: 40, height: 20, top: 10, left: 10, bottom: 30, right: 50 };

function shown<T extends HTMLElement>(element: T): T {
  element.getBoundingClientRect = () => ({
    ...BOX,
    x: 10,
    y: 10,
    toJSON: () => BOX,
  });
  return element;
}

function html(markup: string): HTMLElement {
  const holder = document.createElement('div');
  holder.innerHTML = markup;
  document.body.appendChild(holder);
  for (const element of holder.querySelectorAll<HTMLElement>('*')) {
    if (!element.hasAttribute('data-hidden')) {
      shown(element);
    }
  }
  return holder;
}

function menu(...labels: string[]): HTMLElement {
  return html(
    `<div data-slot="menu-panel">${labels
      .map(
        (label) =>
          `<div role="option"><span data-slot="menu-item-label">${label}</span></div>`,
      )
      .join('')}</div>`,
  );
}

const ROW =
  '<div data-practice-run="r1"><button data-slot="chat-row-more">⋯</button></div>';

let coarse = false;

beforeEach(() => {
  coarse = false;
  HTMLElement.prototype.checkVisibility = () => true;
  vi.stubGlobal('CSS', { escape: (value: string) => value });
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({ matches: coarse })),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

function label(target: ReturnType<typeof coachTarget>): string | undefined {
  return target?.element.textContent?.trim();
}

describe('coachTarget', () => {
  it('points at an open Pin to top of group row beside its menu', () => {
    html(ROW);
    const panel = menu('Change colour', 'Pin to top of group');

    const target = coachTarget('pin', 'r1', 'Fix the login bug');

    expect(label(target)).toBe('Pin to top of group');
    expect(target?.text).toBe('Choose Pin to top of group.');
    expect(target?.beside).toBe(true);
    expect(target?.avoid).toBe(panel.firstElementChild);
  });

  it("points at the sample thread's menu button while no menu is open", () => {
    html(ROW);

    const target = coachTarget('pin', 'r1', 'Fix the login bug');

    expect(target?.element.dataset.slot).toBe('chat-row-more');
    expect(target?.reveal?.dataset.practiceRun).toBe('r1');
    expect(target?.text).toBe(
      'Open the menu of “Fix the login bug”: press ⋯, or right-click the thread.',
    );
  });

  it('says tap on a touch screen', () => {
    coarse = true;
    html(ROW);

    expect(coachTarget('pin', 'r1', 'Fix the login bug')?.text).toBe(
      'Tap ⋯ on “Fix the login bug” to open its menu.',
    );
  });

  it('prefers the red swatch in the deepest menu over Change colour', () => {
    html(ROW);
    menu('Change colour');
    menu(GROUP_COLOR_LABEL.blue, GROUP_COLOR_LABEL.red);

    const target = coachTarget('color', 'r1', 'Fix the login bug');

    expect(label(target)).toBe(GROUP_COLOR_LABEL.red);
    expect(target?.text).toBe('Pick red, for urgent.');
  });

  it('points at the group name field once it is open', () => {
    html(ROW);
    menu('Move to group', 'New group…');
    html('<input data-tour="group-rename" />');

    const target = coachTarget('group', 'r1', 'Fix the login bug');

    expect(target?.element.dataset.tour).toBe('group-rename');
    expect(target?.text).toBe(
      'Name the group, for example Billing, then press Enter.',
    );
  });

  it('answers null when neither a menu row nor the sample thread is on screen', () => {
    html('<div data-practice-run="r1" data-hidden></div>');

    expect(coachTarget('group', 'r1', 'Fix the login bug')).toBeNull();
  });
});
