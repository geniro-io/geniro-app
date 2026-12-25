// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { GROUP_COLOR_LABEL } from '../chats/run-group';
import { type CoachContext, coachTarget } from './practice-coach';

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

beforeEach(() => {
  HTMLElement.prototype.checkVisibility = () => true;
  vi.stubGlobal('CSS', { escape: (value: string) => value });
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

function label(target: ReturnType<typeof coachTarget>): string | undefined {
  return target?.element.textContent?.trim();
}

describe('coachTarget', () => {
  const where = (overrides: Partial<CoachContext> = {}): CoachContext => ({
    runId: 'r1',
    title: 'Fix the login bug',
    projectName: null,
    runsAsTeam: false,
    teamName: null,
    ...overrides,
  });

  it('points at an open Pin to top of group row beside its menu', () => {
    html(ROW);
    const panel = menu('Change colour', 'Pin to top of group');

    const target = coachTarget('pin', where());

    expect(label(target)).toBe('Pin to top of group');
    expect(target?.text).toBe('Choose Pin to top of group.');
    expect(target?.beside).toBe(true);
    expect(target?.avoid).toBe(panel.firstElementChild);
  });

  it('prefers the red swatch in the deepest menu over Change colour', () => {
    html(ROW);
    menu('Change colour');
    menu(GROUP_COLOR_LABEL.blue, GROUP_COLOR_LABEL.red);

    const target = coachTarget('color', where());

    expect(label(target)).toBe(GROUP_COLOR_LABEL.red);
    expect(target?.text).toBe('Pick red, for urgent.');
  });

  it('answers null when neither a menu row nor the sample thread is on screen', () => {
    html('<div data-practice-run="r1" data-hidden></div>');

    expect(coachTarget('group', where())).toBeNull();
  });

  it('points at New project while no project exists yet', () => {
    html('<button data-tour="new-project">New project</button>');

    const target = coachTarget('project', where());

    expect(target?.element.dataset.tour).toBe('new-project');
    expect(target?.text).toBe(
      'Press New project. The sample folder is filled in for you.',
    );
  });

  it('points at the name field of a new configuration while it is empty', () => {
    html(
      '<input data-tour="config-name" /><button data-tour="config-save">Done</button>',
    );

    const target = coachTarget('config', where({ projectName: 'Shop' }));

    expect(target?.element.dataset.tour).toBe('config-name');
    expect(target?.text).toBe('Name it, for example Quick fix.');
  });

  it('points at Done to save once the project is picked', () => {
    html(
      '<input data-tour="config-name" value="Quick fix" /><button aria-label="Project this configuration binds its runs to">Shop</button><button data-tour="config-save">Done</button>',
    );

    const target = coachTarget('config', where({ projectName: 'Shop' }));

    expect(target?.element.dataset.tour).toBe('config-save');
    expect(target?.text).toBe('Press Done to save it.');
  });
});

describe('the ways into the project and configuration steps', () => {
  const none: CoachContext = {
    runId: null,
    title: null,
    projectName: null,
    runsAsTeam: false,
    teamName: null,
  };
  const named: CoachContext = { ...none, projectName: 'Shop website (sample)' };

  it.each([
    [
      'Projects in the rail',
      'project' as const,
      none,
      '<a data-tour="nav-projects">Projects</a>',
      'Open Projects.',
    ],
    [
      "the sample project's Runs with while it names no model",
      'project' as const,
      named,
      '<button data-tour="project-run-config" data-run-set="false">Runs with</button>',
      'Open Runs with and pick an agent and a model.',
    ],
    [
      'the arrow beside New chat',
      'config' as const,
      named,
      '<button data-tour="new-chat-menu">v</button><a data-tour="nav-chats">Chats</a>',
      'Open the arrow beside New chat.',
    ],
    [
      'Chats when the list is not on screen',
      'config' as const,
      named,
      '<a data-tour="nav-chats">Chats</a>',
      'Open Chats.',
    ],
  ])('points at %s', (_case, step, context, markup, text) => {
    html(markup);

    expect(coachTarget(step, context)?.text).toBe(text);
  });

  it('points at New configuration… in the open menu before the arrow', () => {
    html('<button data-tour="new-chat-menu">v</button>');
    menu('Manage configurations…', 'New configuration…');

    const target = coachTarget('config', named);

    expect(label(target)).toBe('New configuration…');
    expect(target?.beside).toBe(true);
  });
});

describe('the team and project rule steps', () => {
  const sample: CoachContext = {
    runId: null,
    title: null,
    projectName: 'Shop website (sample)',
    runsAsTeam: false,
    teamName: 'Plan, build, review (sample)',
  };

  it.each([
    [
      "the sample project's card in the gallery",
      'team' as const,
      sample,
      '<div data-slot="library-card"><button aria-label="Open Shop website (sample)">card</button></div><a data-tour="nav-projects">Projects</a>',
      'Open “Shop website (sample)”.',
    ],
    [
      'Projects when no card is on screen',
      'team' as const,
      sample,
      '<a data-tour="nav-projects">Projects</a>',
      'Open Projects.',
    ],
    [
      'Runs with on the project page',
      'team' as const,
      sample,
      '<div data-slot="project-page"><button data-tour="project-run-config">Runs with</button></div>',
      'Open Runs with.',
    ],
    [
      'the agent-or-team field of Runs with once it is open',
      'team' as const,
      sample,
      '<div data-slot="project-page"><button data-tour="project-run-config">Runs with</button></div><button aria-label="Agent or team for this project">Claude</button>',
      'Open Agent or team and pick a team. Its members then run this project.',
    ],
    [
      "the Reviewer in the project's team",
      'rule' as const,
      { ...sample, runsAsTeam: true },
      '<div data-slot="project-team"><button aria-label="Open Builder">B</button><button aria-label="Open Reviewer">R</button></div>',
      'Open a member to give it a rule only for this project.',
    ],
    [
      "the member's own row for this project once its panel is open",
      'rule' as const,
      { ...sample, runsAsTeam: true },
      '<div data-slot="project-team"><button aria-label="Open Reviewer">R</button></div><div data-slot="side-sheet"><button data-view="extra">Only in Shop website (sample)</button></div>',
      'Open Only in Shop website (sample) to give this member a rule for it.',
    ],
    [
      "the member's extra instructions once that row is open",
      'rule' as const,
      { ...sample, runsAsTeam: true },
      '<div data-slot="project-team"><button aria-label="Open Reviewer">R</button></div><textarea id="member-project-instructions"></textarea>',
      'Write a rule, for example: also run the end-to-end tests. It saves by itself.',
    ],
    [
      'the Instructions row when the project runs as no team',
      'rule' as const,
      sample,
      '<div data-slot="project-page"><button data-section-row="instructions">Instructions</button></div>',
      'Open Instructions.',
    ],
    [
      'Add instruction on the Instructions page',
      'rule' as const,
      sample,
      '<button data-tour="project-add-instruction">Add instruction</button>',
      'Press Add instruction, pick Every run, then write a rule, for example: run the end-to-end tests.',
    ],
  ])('points at %s', (_case, step, context, markup, text) => {
    html(markup);

    expect(coachTarget(step, context)?.text).toBe(text);
  });

  it('points at the sample team in the open team picker first', () => {
    html('<button aria-label="Agent or team for this project">Claude</button>');
    menu('Mine', 'Plan, build, review (sample)');

    const target = coachTarget('team', sample);

    expect(label(target)).toBe('Plan, build, review (sample)');
    expect(target?.text).toBe('Pick “Plan, build, review (sample)”.');
  });

  it('points at the Reviewer row rather than the first member', () => {
    html(
      '<div data-slot="project-team"><button aria-label="Open Builder">B</button><button aria-label="Open Reviewer">R</button></div>',
    );

    expect(label(coachTarget('rule', { ...sample, runsAsTeam: true }))).toBe(
      'R',
    );
  });
});
