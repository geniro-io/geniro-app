import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { MEMORY_SETTINGS } from './catalog/memory';
import { settingPath, SettingsNav } from './settings-nav';
import { SETTINGS_NAV, SETTINGS_SECTIONS } from './settings-sections';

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
    const markup = renderToStaticMarkup(
      createElement(SettingsNav, {
        section: 'memory',
        sectionOpen: false,
        narrow: false,
        onOpen: () => undefined,
        counts: {},
        countTitles: {},
        values: {},
        query: 'agent',
        onQueryChange: () => undefined,
        results: [MEMORY_SETTINGS.agentNotes],
        onPick: () => undefined,
        resultCount: () => 0,
      }),
    );

    const row = /data-setting-result="[^"]*"[^>]*class="([^"]*)"/.exec(markup);
    expect(row?.[1]).toContain('min-h-row');
    expect(row?.[1]).not.toContain('py-[5px]');
  });
});
