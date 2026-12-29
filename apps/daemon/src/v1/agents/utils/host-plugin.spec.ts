import { describe, expect, it } from 'vitest';

import { pluginProposal } from '../__tests__/plugin-proposal';
import type { HostPluginProposal } from '../chat.types';
import {
  hostPluginResultText,
  isHostPluginCall,
  pluginCardInput,
  pluginCardKey,
  pluginVerdict,
  readHostPluginProposal,
} from './host-plugin';
import { mcpToolName } from './mcp-tool-name';

const PROPOSAL = pluginProposal({
  buttons: [{ id: 'retry', command: 'echo retry', confirm: false }],
  sample: { items: [] },
});

const UPDATE: HostPluginProposal = {
  ...PROPOSAL,
  text: 'name: Prod deploys\ncommand: echo 2\n',
  previousText: 'name: Prod deploys\ncommand: echo 1\n',
  baseHash: 'hash-1',
};

describe('pluginCardInput', () => {
  it('carries the whole file text as new_string, and no old text for a new plugin', () => {
    const input = pluginCardInput(PROPOSAL);

    expect(input).toMatchObject({
      summary: 'Add plugin Prod deploys',
      slug: 'prod-deploys',
      command: 'echo 2',
      folders: ['/srv/deploys'],
      new_string: PROPOSAL.text,
    });
    expect(input).not.toHaveProperty('old_string');
    expect(input).not.toHaveProperty('diff');
  });

  it('carries the old text and a diff for an update', () => {
    const input = pluginCardInput(UPDATE);

    expect(input).toMatchObject({
      summary: 'Update plugin Prod deploys',
      old_string: UPDATE.previousText,
      new_string: UPDATE.text,
    });
    expect(input.diff).toContain('-command: echo 1\n+command: echo 2');
  });
});

describe('pluginVerdict', () => {
  it('records a save with the slug it was saved as', () => {
    expect(
      pluginVerdict({ status: 'saved', slug: 'prod-deploys', path: '/p.yaml' }),
    ).toEqual({ outcome: 'saved', answer: 'saved as prod-deploys' });
  });

  it('records a stale approval as not saved, with the reason', () => {
    expect(
      pluginVerdict({ status: 'stale', reason: 'the plugin changed' }),
    ).toEqual({ outcome: 'not-saved', answer: 'the plugin changed' });
  });

  it.each([
    ['a rejection', { status: 'declined' as const }],
    ['a card that was posted', { status: 'posted' as const }],
    [
      'a card no one could put up',
      { status: 'unavailable' as const, reason: 'no turn' },
    ],
  ])('records nothing for %s', (_name, outcome) => {
    expect(pluginVerdict(outcome)).toEqual({});
  });
});

describe('readHostPluginProposal', () => {
  it('reads back the proposal it was stored as', () => {
    expect(
      readHostPluginProposal(JSON.parse(JSON.stringify(UPDATE)) as unknown),
    ).toEqual(UPDATE);
  });

  it.each([
    ['no text', { text: undefined }],
    ['a refresh of zero minutes', { refreshMinutes: 0 }],
    [
      'a button whose confirm is not a boolean',
      { buttons: [{ id: 'x', command: 'y', confirm: 'yes' }] },
    ],
    ['folders that are not a list', { folders: '/srv/deploys' }],
    ['a view holding a string', { view: ['root'] }],
  ])('refuses a proposal with %s', (_name, change) => {
    const stored = JSON.parse(
      JSON.stringify({ ...PROPOSAL, ...change }),
    ) as unknown;

    expect(readHostPluginProposal(stored)).toBeNull();
  });

  it('reads back the proposal of a plugin with a page, its sites, files and summary included', () => {
    const page = pluginProposal({
      view: null,
      page: 'index.html',
      sites: [{ site: 'api.github.com', isNew: true, plain: false }],
      files: [
        {
          path: 'app.js',
          size: 12,
          change: 'changed',
          kind: 'text',
          hidden: ['U+202E'],
        },
      ],
      summary: { value: '79%', state: 'ok' },
      places: ['strip'],
      placesKeptOff: ['command_center'],
    });

    expect(
      readHostPluginProposal(JSON.parse(JSON.stringify(page)) as unknown),
    ).toEqual(page);
  });

  it('still reads a card stored before plugins were folders, naming no copy Approve could write', () => {
    const stored = {
      slug: 'prod-deploys',
      name: 'Prod deploys',
      text: 'name: Prod deploys\ncommand: echo 2\n',
      previousText: null,
      baseHash: null,
      command: 'echo 2',
      folders: ['/srv/deploys'],
      refreshMinutes: 5,
      timeoutSeconds: 30,
      buttons: [],
      view: [{ id: 'root', component: 'Column', children: [] }],
      sample: { items: [] },
    };

    expect(readHostPluginProposal(stored)).toEqual({
      ...stored,
      agent: null,
      schedule: null,
      message: null,
      id: null,
      filesHash: null,
      page: null,
      sites: [],
      files: [],
      summary: null,
      places: [],
      placesKeptOff: [],
    });
  });

  it('refuses a value that is not an object', () => {
    expect(readHostPluginProposal('save_plugin')).toBeNull();
    expect(readHostPluginProposal(null)).toBeNull();
  });
});

describe('pluginCardKey', () => {
  it('takes a re-ask over the same files for the same card, and another file of the page for another card', () => {
    const asked = pluginCardKey(PROPOSAL);

    expect(
      pluginCardKey({
        ...PROPOSAL,
        id: '00000000-0000-4000-8000-000000000001',
      }),
    ).toBe(asked);
    expect(pluginCardKey({ ...PROPOSAL, filesHash: 'b'.repeat(64) })).not.toBe(
      asked,
    );
  });
});

describe('isHostPluginCall', () => {
  it.each(['save_plugin', 'read_plugin'])(
    'lets %s of geniro through with no permission question, never one of another server',
    (tool) => {
      const named = mcpToolName('geniro', tool);
      expect(isHostPluginCall('geniro', named)).toBe(true);
      expect(isHostPluginCall('someone-else', named)).toBe(false);
      expect(isHostPluginCall(null, named)).toBe(false);
      expect(isHostPluginCall('geniro', `echo "${named}"`)).toBe(false);
    },
  );
});

describe('hostPluginResultText', () => {
  it('tells the agent to stop once the card is posted', () => {
    expect(
      hostPluginResultText({ status: 'posted', buttons: 'Save or Discard' }),
    ).toContain('STOP HERE');
  });

  it('says a switched-off plugin shows no block', () => {
    const text = hostPluginResultText({
      status: 'saved',
      slug: 'prod-deploys',
      path: '/p.yaml',
      disabled: true,
    });

    expect(text).toContain('switched off');
    expect(text).not.toContain('its block shows');
  });

  it('does not tell the agent to stop once the card is answered', () => {
    expect(
      hostPluginResultText({
        status: 'saved',
        slug: 'prod-deploys',
        path: '/p.yaml',
      }),
    ).not.toContain('STOP HERE');
  });
});
