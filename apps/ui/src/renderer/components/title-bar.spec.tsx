// @vitest-environment jsdom
import type { ReactNode } from 'react';
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it } from 'vitest';

import {
  TITLEBAR_CONTENT_INSET,
  TRAFFIC_LIGHT_INSET,
  TRAFFIC_LIGHT_WIDTH,
  UPDATE_COMMAND,
  type UpdateState,
} from '../../shared/contracts';
import { mountRoots } from '../__tests__/mount-into-document';
import { footerUpdate } from '../updates/update-status';
import { TitleBar } from './title-bar';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

const openRoot = mountRoots();

function bar(
  options: {
    update?: {
      state: UpdateState | null;
      engaged?: boolean;
      onInstall?: () => void;
      onRelaunch?: () => void;
    };
    onOpenSearch?: () => void;
    menu?: ReactNode;
    waiting?: ReactNode;
    activity?: ReactNode;
  } = {},
): HTMLDivElement {
  ({ root, container } = openRoot());
  act(() => {
    root!.render(
      <TitleBar
        // Through the REAL projection, not a hand-made value: what the bar
        // shows for a given phase is the thing under test, so a fixture that
        // skipped `footerUpdate` would pin the markup against a shape nothing
        // produces.
        update={footerUpdate(
          options.update?.state ?? null,
          options.update?.engaged ?? false,
        )}
        onInstallUpdate={options.update?.onInstall}
        onRelaunchUpdate={options.update?.onRelaunch}
        onOpenSearch={options.onOpenSearch}
        menu={options.menu}
        waiting={options.waiting}
        activity={options.activity}
      />,
    );
  });
  return container;
}

/** An `UpdateState` with only the fields a case cares about spelled out. */
function updateState(patch: Partial<UpdateState>): UpdateState {
  return {
    channel: 'stable',
    heldBeta: null,
    phase: 'idle',
    version: null,
    progress: null,
    message: null,
    currentVersion: '1.2.3',
    canInstall: true,
    failedPhase: null,
    lastFailure: null,
    environment: {
      os: 'macOS 15.0',
      arch: 'arm64',
      installPath: '/Applications/Geniro.app',
      logPath: '/Users/test/Library/Logs/Geniro/update.log',
    },
    ...patch,
  };
}

const updateControl = (el: HTMLElement): HTMLButtonElement | null =>
  el.querySelector<HTMLButtonElement>('[data-slot="update-control"]');

const searchField = (el: HTMLElement): HTMLElement | null =>
  el.querySelector<HTMLElement>('[data-slot="titlebar-search"]');

const tracks = (el: HTMLElement): string[] =>
  el
    .querySelector<HTMLElement>('[data-slot="titlebar"]')!
    .style.gridTemplateColumns.replace(/\s*,\s*/g, ',')
    .split(/(?<=\))\s+(?=minmax)/);

describe('TitleBar', () => {
  it('clears the window buttons, by their measured footprint rather than a guess', () => {
    // REPORTED as "this is crooked". The reservation used to be a hand-written
    // `pl-[50px]` derived from a 52px button group — right for years of macOS,
    // wrong on 26, where the group measures 59.5px. Eight pixels short is the
    // green button drawn over what sits beside it. Asserted against the shared
    // constant so a re-measure moves the reservation with it, rather than
    // against a literal this test would simply restate.
    const [clearance] = tracks(bar());

    expect(
      Number.parseFloat(/^minmax\(([\d.]+)px/.exec(clearance!)![1]!),
    ).toBeGreaterThanOrEqual(TRAFFIC_LIGHT_INSET.x + TRAFFIC_LIGHT_WIDTH);
    expect(TITLEBAR_CONTENT_INSET).toBeGreaterThanOrEqual(
      TRAFFIC_LIGHT_INSET.x + TRAFFIC_LIGHT_WIDTH,
    );
  });

  it('shows the logo ahead of the menu button, as no control, so the strip still drags the window', () => {
    const el = bar({ menu: <button type="button">Collapse menu</button> });

    const logo = el.querySelector('img[alt="Geniro"]')!;
    const toggle = el.querySelector('button')!;
    expect(
      logo.compareDocumentPosition(toggle) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(logo.closest('button, a, [role="button"], .app-no-drag')).toBeNull();
  });

  it('opens the chat search when the field is pressed', () => {
    const opened: string[] = [];
    const field = searchField(
      bar({ onOpenSearch: () => opened.push('search') }),
    );

    act(() => {
      field?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(opened).toEqual(['search']);
  });

  it('offers the update, and reports which version it is offering', () => {
    const installed: string[] = [];
    const el = bar({
      update: {
        state: updateState({ phase: 'available', version: '1.47.0' }),
        onInstall: () => installed.push('pressed'),
      },
    });

    const button = updateControl(el);
    expect(button?.title).toContain('1.47.0');
    act(() => {
      button?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(installed).toEqual(['pressed']);
  });

  it('offers a non-interactive readout, never a dead button, for an update this install cannot apply', () => {
    const el = bar({
      update: {
        state: updateState({
          phase: 'available',
          version: '1.47.0',
          canInstall: false,
          message: `Update with: ${UPDATE_COMMAND}`,
        }),
      },
    });
    // Not the pressable control — the shell's rule is "no dead affordance".
    expect(updateControl(el)).toBeNull();

    const readout = el.querySelector('[data-slot="update-readout"]');
    expect(readout?.tagName).not.toBe('BUTTON');
    expect(readout?.getAttribute('title')).toContain(UPDATE_COMMAND);
  });

  it('reports a download in flight, and refuses to be pressed', () => {
    const el = bar({
      update: {
        state: updateState({
          phase: 'downloading',
          version: '1.47.0',
          progress: 0.62,
        }),
      },
    });

    const button = updateControl(el);
    expect(button?.textContent?.trim()).toBe('Updating 62%');
    expect(button?.disabled).toBe(true);
  });

  it('offers a restart once the swap is done, and its card relaunches rather than reinstalling', () => {
    const pressed: string[] = [];
    const el = bar({
      update: {
        state: updateState({ phase: 'ready', version: '1.47.0' }),
        onInstall: () => pressed.push('install'),
        onRelaunch: () => pressed.push('relaunch'),
      },
    });

    act(() => {
      updateControl(el)?.dispatchEvent(
        new MouseEvent('click', { bubbles: true }),
      );
    });

    act(() => {
      [...document.querySelectorAll('button')]
        .find((button) => button.textContent === 'Restart now')!
        .click();
    });

    // The distinction is the whole point of the phase: the bundle is already on
    // disk, so installing again would re-download it and never restart.
    expect(pressed).toEqual(['relaunch']);
  });

  it('reports a failed install the user started, and stays silent about one they did not', () => {
    const failed = updateState({
      phase: 'error',
      message: 'checksum did not match',
    });

    // Nothing was pressed, so this is a background check that could not reach
    // GitHub — not a fault to put a warning glyph in the title bar for.
    expect(updateControl(bar({ update: { state: failed } }))).toBeNull();
    act(() => {
      root?.unmount();
    });
    container?.remove();

    const engaged = bar({
      update: { state: failed, engaged: true, onInstall: () => undefined },
    });
    // main's own words, carried through rather than re-worded here.
    expect(updateControl(engaged)?.title).toContain('checksum did not match');
  });

  it('carries neither a version nor a daemon-status readout', () => {
    // Both were reported out of the band, in that order — the version to the
    // app menu (`main/app-menu.ts`), the status to nowhere, because a daemon
    // that is not answering already raises the alert line (`AlertStrip`) across every
    // view. Pinned three ways, since each half could come back on its own: the
    // slot the readout rendered into, the STATUS DOT it was built from (a
    // version-less readout would still draw one), and any digit at all in the
    // bar's own chrome, which is what a restored version looks like.
    const rendered = bar({ onOpenSearch: () => undefined });

    expect(rendered.querySelector('[data-slot="titlebar-status"]')).toBeNull();
    expect(rendered.querySelectorAll('span.rounded-full')).toHaveLength(0);
    expect(rendered.textContent).not.toMatch(/\d/);
  });
});
