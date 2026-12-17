// @vitest-environment jsdom
import { act, createElement } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { createLiveValue } from '../components/live-value';
import { MEMORY_SETTINGS } from './catalog/memory';
import { settingPath, SettingsNav } from './settings-nav';
import { SETTINGS_NAV, SETTINGS_SECTIONS } from './settings-sections';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

const openRoot = mountRoots();

describe('settingPath', () => {
  it('names the section a row stands in', () => {
    expect(settingPath(MEMORY_SETTINGS.agentNotes)).toBe('Memory');
  });
});

describe('SETTINGS_NAV', () => {
  it('puts the App group first, General at its head', () => {
    expect(SETTINGS_NAV.map((group) => group.title)).toEqual([
      'App',
      'Agents',
      'What agents know',
      'Access',
    ]);
    expect(SETTINGS_SECTIONS[0]).toBe('general');
  });
});

describe('SettingsNav search results', () => {
  it('draws a result as one 44px line, with no vertical padding on top of its two lines', () => {
    ({ root, container } = openRoot());
    act(() => {
      root!.render(
        createElement(SettingsNav, {
          section: 'memory',
          sectionOpen: false,
          narrow: false,
          onOpen: () => undefined,
          counts: {},
          countTitles: {},
          values: {},
          query: createLiveValue('agent'),
          resultsOf: () => [MEMORY_SETTINGS.agentNotes],
          onPick: () => undefined,
          resultCount: () => 0,
        }),
      );
    });

    const row = container.querySelector<HTMLElement>('[data-setting-result]');
    expect(row?.className).toContain('min-h-row');
    expect(row?.className).not.toContain('py-[5px]');
  });
});
