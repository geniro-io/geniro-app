import { describe, expect, it } from 'vitest';

import type { AppSettingsSnapshot } from '../../../app-settings/app-settings.types';
import { configDirToken } from '../../../teams/utils/config-dir-redaction';
import {
  readReadSettingsArgs,
  readSettingsAnswer,
} from './read-settings.reader';

const snapshot: AppSettingsSnapshot = {
  revision: 'rev-1',
  settings: {
    runConfigs: [],
    fastActions: [],
    configProfiles: [
      {
        id: 'cp-1',
        name: 'Work',
        agent: 'claude',
        dir: '/profiles/work',
        color: 'blue',
      },
    ],
    customInstructions: '',
    replyLanguage: '',
    theme: 'dark',
    commandCenterInstructions: '',
    memory: { enabled: true, agentWrites: 'active', nativeMemoryOff: false },
    knowledge: { enabled: true, agentWrites: 'direct' },
    lessons: { mode: 'off', reflector: null, checker: null },
    keptSessionIdleMinutes: 60,
    semanticSearch: {
      enabled: false,
      sources: { memory: true, knowledge: true, chats: true },
      chatWindowDays: null,
    },
    commitAttribution: {
      mode: 'coauthor',
      nameTemplate: '{name} ({team})',
      addressTemplate: '{member}.{team}@agents.geniro.invalid',
      agentTrailer: false,
    },
    keptSessionLimit: null,
    agentsAtOnce: null,
  },
};

describe('readSettingsAnswer', () => {
  it('answers unavailable, with an error, while the app has sent no settings', () => {
    expect(readSettingsAnswer(null, undefined)).toMatchObject({
      isError: true,
      text: expect.stringContaining('Unavailable'),
    });
  });

  it('serves the requested fields with each profile folder as a token', () => {
    const answer = readSettingsAnswer(snapshot, ['configProfiles', 'theme']);

    expect(answer.isError).toBe(false);
    expect(answer.text).toContain(configDirToken('/profiles/work'));
    expect(answer.text).not.toContain('/profiles/work');
    expect(answer.text).toContain('"theme": "dark"');
    expect(answer.text).not.toContain('memory');
  });
});

describe('readReadSettingsArgs', () => {
  it('refuses a field the settings do not hold', () => {
    expect(readReadSettingsArgs({ fields: ['cliPaths'] })).toMatchObject({
      ok: false,
    });
  });

  it('reads the fields it names', () => {
    expect(readReadSettingsArgs({ fields: ['theme'] })).toEqual({
      ok: true,
      query: { fields: ['theme'] },
    });
  });
});
