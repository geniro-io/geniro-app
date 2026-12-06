import type { PracticeStepId } from '../../shared/contracts';
import { GROUP_COLOR_LABEL } from '../chats/run-group';
import { tabId, tabPanelId } from '../components/tab-strip';
import { MENU_PANEL_SELECTOR } from '../components/ui/menu';
import { narrowViewportQuery } from '../components/use-narrow-viewport';

export interface CoachTarget {
  element: HTMLElement;
  text: string;
  /** A row whose hover-only controls the spotlight needs shown. */
  reveal?: HTMLElement;
  /** A menu row: the bubble stands beside it, clear of the rows under it. */
  beside?: boolean;
  /** The open menu the row is in, which the bubble must not cover. */
  avoid?: HTMLElement;
}

function visible(element: HTMLElement): boolean {
  const rect = element.getBoundingClientRect();
  return (
    rect.width > 0 &&
    rect.height > 0 &&
    element.checkVisibility({ visibilityProperty: true })
  );
}

/** An open menu's row by its label, the deepest open menu first. */
function menuOption(
  labels: readonly string[],
): { option: HTMLElement; panel: HTMLElement } | null {
  const panels = [
    ...document.querySelectorAll<HTMLElement>(MENU_PANEL_SELECTOR),
  ].reverse();
  for (const panel of panels) {
    for (const option of panel.querySelectorAll<HTMLElement>(
      '[role="option"]',
    )) {
      const label = option
        .querySelector('[data-slot="menu-item-label"]')
        ?.textContent?.trim();
      if (label !== undefined && labels.includes(label) && visible(option)) {
        return { option, panel };
      }
    }
  }
  return null;
}

function sampleRow(runId: string): HTMLElement | null {
  const row = document.querySelector<HTMLElement>(
    `[data-practice-run="${CSS.escape(runId)}"]`,
  );
  return row !== null && visible(row) ? row : null;
}

function rowMenuButton(runId: string): HTMLElement | null {
  return (
    sampleRow(runId)?.querySelector<HTMLElement>(
      '[data-slot="chat-row-more"]',
    ) ?? null
  );
}

function groupRenameField(): HTMLElement | null {
  const field = document.querySelector<HTMLElement>(
    '[data-tour="group-rename"]',
  );
  return field !== null && visible(field) ? field : null;
}

const COLOR_LABELS = Object.values(GROUP_COLOR_LABEL);

function touchScreen(): boolean {
  return window.matchMedia(`${narrowViewportQuery()}, (pointer: coarse)`)
    .matches;
}

function rowTarget(runId: string, title: string): CoachTarget | null {
  const button = rowMenuButton(runId);
  const row = sampleRow(runId);
  if (button !== null && row !== null) {
    return {
      element: button,
      reveal: row,
      text: touchScreen()
        ? `Tap ⋯ on “${title}” to open its menu.`
        : `Open the menu of “${title}”: press ⋯, or right-click the thread.`,
    };
  }
  return row === null
    ? null
    : { element: row, text: `Right-click “${title}” to open its menu.` };
}

function firstVisible(selector: string): HTMLElement | null {
  for (const element of document.querySelectorAll<HTMLElement>(selector)) {
    if (visible(element)) {
      return element;
    }
  }
  return null;
}

function tourTarget(name: string): HTMLElement | null {
  return firstVisible(`[data-tour="${name}"]`);
}

const CONFIG_PROJECT_FIELD =
  '[aria-label="Project this configuration binds its runs to"]';

function tourStep(name: string, text: string): CoachTarget | null {
  const element = tourTarget(name);
  return element === null ? null : { element, text };
}

/** What "Show me" knows about the sample items it points at. */
export interface CoachContext {
  /** The sample thread a thread step works on. */
  runId: string | null;
  title: string | null;
  /** The sample project, once there is one. */
  projectName: string | null;
  /** The sample project runs as a team. */
  runsAsTeam: boolean;
  /** The team the practice made, by name, when it made one. */
  teamName: string | null;
}

function runDefaultsTarget(where: string): CoachTarget | null {
  const trigger = tourTarget('project-run-config');
  return (
    tourStep('project-model', 'Pick a model, for example Sonnet.') ??
    (trigger !== null && trigger.dataset.runSet !== 'true'
      ? {
          element: trigger,
          text: `Open ${where} and pick an agent and a model.`,
        }
      : null)
  );
}

function navTarget(view: 'projects' | 'chats'): CoachTarget | null {
  if (view === 'projects') {
    return (
      tourStep('nav-projects', 'Open Projects.') ??
      tourStep('nav-more', 'Tap More, then Projects.')
    );
  }
  return tourStep('nav-chats', 'Open Chats.');
}

function projectTarget(context: CoachContext): CoachTarget | null {
  const create = tourTarget('project-create');
  if (create !== null) {
    return (
      runDefaultsTarget('Default agent or team') ?? {
        element: create,
        text: 'Press Create project.',
      }
    );
  }
  if (context.projectName !== null) {
    return runDefaultsTarget('Runs as') ?? navTarget('projects');
  }
  return (
    tourStep(
      'new-project',
      'Press New project. The sample folder is filled in for you.',
    ) ?? navTarget('projects')
  );
}

function configTarget(
  context: CoachContext,
  option: (labels: readonly string[], text: string) => CoachTarget | null,
): CoachTarget | null {
  const save = tourTarget('config-save');
  if (save !== null) {
    const name = tourTarget('config-name');
    if (name instanceof HTMLInputElement && name.value.trim() === '') {
      return { element: name, text: 'Name it, for example Quick fix.' };
    }
    const project = firstVisible(CONFIG_PROJECT_FIELD);
    if (
      project !== null &&
      context.projectName !== null &&
      !(project.textContent ?? '').includes(context.projectName)
    ) {
      return {
        element: project,
        text: `Pick “${context.projectName}” as its project.`,
      };
    }
    return { element: save, text: 'Press Done to save it.' };
  }
  return (
    option(['New configuration…'], 'Choose New configuration….') ??
    tourStep('new-chat-menu', 'Open the arrow beside New chat.') ??
    navTarget('chats')
  );
}

function unselectedTab(tab: 'settings' | 'instructions'): HTMLElement | null {
  const element = document.getElementById(tabId('project', tab));
  return element !== null &&
    visible(element) &&
    element.getAttribute('aria-selected') !== 'true'
    ? element
    : null;
}

/** The way onto the sample project's page: its card in the gallery, else Projects. */
function intoProject(projectName: string | null): CoachTarget | null {
  if (projectName === null) {
    return navTarget('projects');
  }
  const card = firstVisible(
    `[data-slot="library-card"] [aria-label="${CSS.escape(`Open ${projectName}`)}"]`,
  );
  return card === null
    ? navTarget('projects')
    : { element: card, text: `Open “${projectName}”.` };
}

function teamTarget(
  context: CoachContext,
  option: (labels: readonly string[], text: string) => CoachTarget | null,
): CoachTarget | null {
  const picked =
    context.teamName === null
      ? null
      : option([context.teamName], `Pick “${context.teamName}”.`);
  if (picked !== null) {
    return picked;
  }
  const chooser = firstVisible('[aria-label^="Choose a team for"]');
  if (chooser !== null) {
    return {
      element: chooser,
      text: 'Open Choose a team… and pick a team. Its members then run this project.',
    };
  }
  const settings = unselectedTab('settings');
  return settings !== null
    ? { element: settings, text: 'Open the Settings tab.' }
    : intoProject(context.projectName);
}

function ruleTarget(context: CoachContext): CoachTarget | null {
  const extra = document.getElementById('member-project-instructions');
  if (extra !== null && visible(extra)) {
    return {
      element: extra,
      text: 'Write a rule, for example: also run the end-to-end tests. It saves by itself.',
    };
  }
  if (context.runsAsTeam) {
    const team = firstVisible('[data-slot="project-team"]');
    const member =
      team?.querySelector<HTMLElement>('[aria-label="Open Reviewer"]') ??
      team?.querySelector<HTMLElement>('[aria-label^="Open "]') ??
      null;
    if (member !== null && visible(member)) {
      return {
        element: member,
        text: 'Open a member to give it a rule only for this project.',
      };
    }
    const settings = unselectedTab('settings');
    return settings !== null
      ? { element: settings, text: 'Open the Settings tab.' }
      : intoProject(context.projectName);
  }
  const panel = document.getElementById(tabPanelId('project', 'instructions'));
  const add =
    panel === null || panel.hidden
      ? null
      : ([...panel.querySelectorAll<HTMLElement>('button')].find(
          (button) =>
            button.textContent?.trim() === 'Add block' && visible(button),
        ) ?? null);
  if (add !== null) {
    return {
      element: add,
      text: 'Press Add block, then write a rule, for example: run the end-to-end tests.',
    };
  }
  const instructions = unselectedTab('instructions');
  return instructions !== null
    ? { element: instructions, text: 'Open the Instructions tab.' }
    : intoProject(context.projectName);
}

/** The bubble's line when nothing the step needs is on screen. */
export function coachFallbackText(
  step: PracticeStepId,
  context: CoachContext,
): string {
  if (step === 'project') {
    return context.projectName === null
      ? 'Open Projects.'
      : `Open “${context.projectName}” in Projects.`;
  }
  if (step === 'config') {
    return 'Open Chats.';
  }
  if (step === 'team' || step === 'rule') {
    return context.projectName === null
      ? 'Open Projects.'
      : `Open “${context.projectName}” in Projects.`;
  }
  return `Open Chats and find “${context.title ?? 'the sample thread'}” in the list.`;
}

/**
 * Where the step's next move is in the window as it stands: the deepest open
 * menu row or dialog control first, the way into the right page last, null
 * when none of them is on screen.
 */
export function coachTarget(
  step: PracticeStepId,
  context: CoachContext,
): CoachTarget | null {
  const option = (
    labels: readonly string[],
    text: string,
  ): CoachTarget | null => {
    const found = menuOption(labels);
    return found === null
      ? null
      : { element: found.option, text, beside: true, avoid: found.panel };
  };
  if (step === 'project') {
    return projectTarget(context);
  }
  if (step === 'config') {
    return configTarget(context, option);
  }
  if (step === 'team') {
    return teamTarget(context, option);
  }
  if (step === 'rule') {
    return ruleTarget(context);
  }
  const { runId, title } = context;
  if (runId === null || title === null) {
    return null;
  }
  if (step === 'pin') {
    return (
      option(['Pin to top of group'], 'Choose Pin to top of group.') ??
      rowTarget(runId, title)
    );
  }
  if (step === 'color') {
    return (
      option([GROUP_COLOR_LABEL.red], 'Pick red, for urgent.') ??
      option(COLOR_LABELS, 'Pick a colour.') ??
      option(['Change colour'], 'Choose Change colour.') ??
      rowTarget(runId, title)
    );
  }
  const field = groupRenameField();
  if (field !== null) {
    return {
      element: field,
      text: 'Name the group, for example Billing, then press Enter.',
    };
  }
  return (
    option(
      ['New group…'],
      'Choose New group… to make a group with this thread in it.',
    ) ??
    option(['Move to group'], 'Choose Move to group.') ??
    rowTarget(runId, title)
  );
}
