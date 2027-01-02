// @vitest-environment jsdom
import { act, createElement } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { createLiveValue } from '../components/live-value';
import { MEMORY_SETTINGS } from './catalog/memory';
import { SettingsNav } from './settings-nav';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

const openRoot = mountRoots();

describe('SettingsNav search results', () => {
  it('draws a result as one 44px line, with no vertical padding on top of its two lines', () => {
    ({ root, container } = openRoot());
    act(() => {
      root!.render(
        createElement(SettingsNav, {
          section: 'memory',
          sectionOpen: false,
          narrow: false,
          remote: false,
          notes: {},
          onOpen: () => undefined,
          counts: {},
          countTitles: {},
          values: {},
          hidden: [],
          query: createLiveValue('agent'),
          resultsOf: () => [MEMORY_SETTINGS.agentNotes],
          macOnlySectionsOf: () => [],
          onPick: () => undefined,
          resultCount: () => 0,
          onHide: () => undefined,
        }),
      );
    });

    const row = container.querySelector<HTMLElement>('[data-setting-result]');
    expect(row?.className).toContain('min-h-row');
    expect(row?.className).not.toContain('py-[5px]');
  });
});
