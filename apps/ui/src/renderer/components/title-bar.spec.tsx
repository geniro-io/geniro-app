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
    waiting?: ReactNode;
    background?: ReactNode;
    usage?: ReactNode;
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
        waiting={options.waiting}
        background={options.background}
        usage={options.usage}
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
  it('is the window’s drag handle, and still lets its own controls be pressed', () => {
    // The OS strip is hidden, so this row IS the drag handle — a window with no
    // `app-region: drag` cannot be moved at all. The catch is the other half: a
    // control inside a drag region never receives the click, because the
    // compositor takes the press for the window.
    const pressed: string[] = [];
    const el = bar({
      update: {
        state: updateState({ phase: 'available', version: '1.47.0' }),
        onInstall: () => pressed.push('install'),
      },
    });
    const titlebar = el.querySelector('[data-slot="titlebar"]');

    expect(titlebar?.classList.contains('app-drag')).toBe(true);
    const control = updateControl(el);
    expect(control?.classList.contains('app-no-drag')).toBe(true);
    act(() => {
      control?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(pressed).toEqual(['install']);
  });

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

  it('is the window’s surface at the title-bar height, with the content inset as its first track', () => {
    const el = bar();
    const titlebar = el.querySelector<HTMLElement>('[data-slot="titlebar"]')!;
    const classes = titlebar.className.split(/\s+/);

    expect(classes).toEqual(
      expect.arrayContaining(['app-drag', 'h-titlebar', 'bg-window', 'grid']),
    );
    expect(tracks(el)[0]).toBe(`minmax(${TITLEBAR_CONTENT_INSET}px,1fr)`);
    expect(titlebar.style.paddingLeft).toBe('');
  });

  it('carries no title text, so the bar names nothing but its controls', () => {
    expect(bar().querySelector('[data-slot="titlebar"]')?.textContent).toBe('');
  });

  it('draws the search field only when there is a search to open', () => {
    expect(searchField(bar())).toBeNull();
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

  it('keeps the search field out of the drag region, in the middle track rather than over the controls', () => {
    const el = bar({ onOpenSearch: () => undefined });
    const field = searchField(el);
    const classes = (field?.getAttribute('class') ?? '').split(/\s+/);

    expect(classes).toEqual(
      expect.arrayContaining(['app-no-drag', 'col-start-2', 'min-w-0']),
    );
    expect(classes).not.toContain('absolute');
    expect(field?.parentElement?.dataset.slot).toBe('titlebar');
    expect(tracks(el)[1]).toBe('minmax(0,min(380px,40%))');
  });

  it('shares the rest of the bar equally between the clearance and the right cluster, and never gives the cluster less than it needs', () => {
    // The field stands on the window's centre because the two tracks round it
    // share what it leaves in equal parts; the cluster's track is never narrower
    // than its content, so a window too narrow for both moves the field aside
    // instead of running it under "N threads waiting" (measured 60px over it at
    // 700px wide when the field was placed from the window's centre).
    const el = bar({
      onOpenSearch: () => undefined,
      waiting: <i data-probe="waiting" />,
    });
    const [clearance, , cluster] = tracks(el);

    expect(clearance).toMatch(/,1fr\)$/);
    expect(cluster).toBe('minmax(max-content,1fr)');
    const cell = el.querySelector<HTMLElement>(
      '[data-slot="titlebar-cluster"]',
    );
    expect(cell?.classList.contains('col-start-3')).toBe(true);
    expect(cell?.querySelector('[data-probe="waiting"]')).not.toBeNull();
  });

  it('fills the search field with the raised block tone, never the window’s own', () => {
    const classes = (
      searchField(bar({ onOpenSearch: () => undefined }))?.getAttribute(
        'class',
      ) ?? ''
    ).split(/\s+/);

    expect(classes).toContain('bg-card');
    expect(classes).not.toContain('bg-accent');
    expect(classes).not.toContain('bg-window');
  });

  it('shows the ⌘K keycap beside the field’s placeholder', () => {
    const field = searchField(bar({ onOpenSearch: () => undefined }));

    expect(field?.textContent).toContain('Search chats…');
    expect(field?.textContent).toContain('⌘K');
  });

  it('spaces nothing with a flex gap, so the centred field is not displaced', () => {
    // A flex `gap` displaces every child after it by its own width — measured
    // 8px out when the bar carried one. jsdom computes no layout, so the gap
    // class is the observable: spacing belongs to the children.
    const bandClasses = (
      bar().querySelector('[data-slot="titlebar"]')?.getAttribute('class') ?? ''
    ).split(/\s+/);

    expect(bandClasses.some((c) => /^gap(-x)?-/.test(c))).toBe(false);
  });

  it('orders the right cluster: the update control first, then waiting, background and usage', () => {
    const el = bar({
      update: {
        state: updateState({ phase: 'available', version: '1.47.0' }),
        onInstall: () => undefined,
      },
      waiting: <i data-probe="waiting" />,
      background: <i data-probe="background" />,
      usage: <i data-probe="usage" />,
    });

    const order = [
      ...el.querySelectorAll<HTMLElement>(
        '[data-slot="titlebar"] [data-slot="update-control"], [data-slot="titlebar"] [data-probe]',
      ),
    ].map((node) => node.dataset.probe ?? node.dataset.slot);

    expect(order).toEqual(['update-control', 'waiting', 'background', 'usage']);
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

  it('states the offer without a filled button', () => {
    // "not a button, something more compact" — a primary-filled pill is the
    // loudest thing in the shell for an offer with no deadline, so the control
    // must not carry the primary FILL. Asserted on the class the fill would
    // come from, because that is the observable the complaint was about.
    const el = bar({
      update: {
        state: updateState({ phase: 'available', version: '1.47.0' }),
        onInstall: () => undefined,
      },
    });

    const button = updateControl(el);
    expect(button?.className).not.toContain('bg-sidebar-primary');
    // …and it says the word "Update" with the version it offers.
    expect(button?.textContent?.trim()).toBe('Update 1.47.0');
  });

  it('offers nothing when there is no update to install', () => {
    expect(updateControl(bar())).toBeNull();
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

  it('offers a restart once the swap is done, and relaunches rather than reinstalling', () => {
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

  it('carries no debug trigger', () => {
    // Removed on request: an unlabelled `>_` opening a developer panel, in the
    // one band every user sees. Pinned as an ABSENCE because that is what was
    // asked for — ⌥⌘L still opens the drawer, and that binding lives in
    // `App.tsx`, outside this component entirely.
    expect(
      bar({
        update: {
          state: updateState({ phase: 'available', version: '1.5.0' }),
        },
      }).querySelector('[aria-label="Debug log"]'),
    ).toBeNull();
  });
});
