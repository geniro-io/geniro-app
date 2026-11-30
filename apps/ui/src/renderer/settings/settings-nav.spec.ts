import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { MEMORY_SETTINGS } from './catalog/memory';
import { settingPath, SettingsNav } from './settings-nav';

describe('settingPath', () => {
  it('names the section and the tab a row stands on', () => {
    expect(settingPath(MEMORY_SETTINGS.agentNotes)).toBe('Memory › Settings');
  });

  it('names only the section for an entry that is the tab itself', () => {
    expect(settingPath(MEMORY_SETTINGS.waitingForReview)).toBe('Memory');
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
