import { describe, expect, it } from 'vitest';

import { SETTINGS_CATALOG } from './catalog/every-setting';
import { defineSettings, searchSettings } from './settings-catalog';

const general = defineSettings('general', {
  updateStatus: {
    label: 'Status',
    description: 'Shows whether an update is available.',
  },
  checkForUpdates: {
    label: 'Check for updates automatically',
    description: 'Looks for a newer release once a day.',
  },
  theme: {
    label: 'Theme',
    help: 'Light or dark, or follow the Mac.',
  },
  archivedChats: {
    label: 'Archived chats',
    description: 'Deleted chats are gone for good.',
    words: 'old threads',
    desktopOnly: true,
  },
});

const entries = Object.values(general);
const idsOf = (query: string, remote = false): string[] =>
  searchSettings(entries, query, remote).map((entry) => entry.id);

describe('searchSettings', () => {
  it('returns nothing for an empty or blank query', () => {
    expect(idsOf('')).toEqual([]);
    expect(idsOf('   ')).toEqual([]);
  });

  it('puts label matches before hint matches, each in catalog order', () => {
    expect(idsOf('update')).toEqual([
      'general.checkForUpdates',
      'general.updateStatus',
    ]);
  });

  it('finds a row by another name of it, after the labels and before the explanations', () => {
    expect(idsOf('threads')).toEqual(['general.archivedChats']);
    const ranked = defineSettings('general', {
      explained: { label: 'First', description: 'About the threads here.' },
      renamed: { label: 'Second', words: 'threads' },
      named: { label: 'Threads kept' },
    });
    expect(
      searchSettings(Object.values(ranked), 'threads', false).map(
        (entry) => entry.id,
      ),
    ).toEqual(['general.named', 'general.renamed', 'general.explained']);
  });

  it('drops desktop-only entries from a paired device and keeps them on the Mac', () => {
    expect(idsOf('chats')).toContain('general.archivedChats');
    expect(idsOf('chats', true)).not.toContain('general.archivedChats');
  });
});

describe('searchSettings over the app’s own settings', () => {
  it('offers a paired device no Sharing row, which its Sharing page does not draw', () => {
    const sharing = (remote: boolean): string[] =>
      searchSettings(SETTINGS_CATALOG, 'share', remote)
        .filter((entry) => entry.section === 'sharing')
        .map((entry) => entry.id);

    expect(sharing(false)).toContain('sharing.defaultPlace');
    expect(sharing(true)).toEqual([]);
  });
});

describe('the app’s own catalog', () => {
  it('never says a row’s line a second time behind its "?"', () => {
    const repeated = SETTINGS_CATALOG.filter(
      (entry) =>
        entry.help !== undefined &&
        entry.description !== undefined &&
        (entry.help.includes(entry.description.replace(/\.$/, '')) ||
          entry.description.includes(entry.help.replace(/\.$/, ''))),
    ).map((entry) => entry.id);

    expect(SETTINGS_CATALOG.some((entry) => entry.help !== undefined)).toBe(
      true,
    );
    expect(repeated).toEqual([]);
  });
});

describe('defineSettings', () => {
  it('builds each id from its section and key, and carries the section', () => {
    expect(general.theme.id).toBe('general.theme');
    expect(general.theme.section).toBe('general');
    expect(general.theme.label).toBe('Theme');
  });
});
