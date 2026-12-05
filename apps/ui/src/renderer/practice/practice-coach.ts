import type { PracticeStepId } from '../../shared/contracts';
import { GROUP_COLOR_LABEL } from '../chats/run-group';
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

/**
 * Where the step's next move is in the window as it stands: the deepest open
 * menu row first, the sample thread's menu button last, null when neither is
 * on screen.
 */
export function coachTarget(
  step: PracticeStepId,
  runId: string,
  title: string,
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
