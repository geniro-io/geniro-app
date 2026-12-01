import { describe, expect, it } from 'vitest';

import { configDirToken } from '../../teams/utils/config-dir-redaction';
import type {
  AppSettingsValues,
  SettingsPatchInput,
} from '../app-settings.types';
import {
  planSettingsChange,
  settingsCardOf,
} from './app-settings-change.utils';
import { agentSettingsView, configDirsOf } from './app-settings-tokens';

const base: AppSettingsValues = {
  runConfigs: [
    {
      id: 'run-1',
      name: 'Atlas',
      cwd: '/work/atlas',
      branch: null,
      target: 'claude',
      model: null,
      effort: null,
      contextWindow: null,
      modelParameters: {},
      approval: 'ask',
      configDir: '/profiles/work',
      projectId: null,
    },
  ],
  fastActions: [{ id: 'fa-1', name: 'Review', description: 'Review the diff' }],
  configProfiles: [
    {
      id: 'cp-1',
      name: 'Work',
      agent: 'claude',
      dir: '/profiles/work',
      color: 'blue',
    },
    {
      id: 'cp-2',
      name: 'Home',
      agent: 'claude',
      dir: '/profiles/home',
      color: 'teal',
    },
  ],
  customInstructions: '',
  replyLanguage: '',
  theme: 'system',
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
  keptSessionLimit: null,
};

const dirs = configDirsOf(base);

describe('planSettingsChange', () => {
  it('plans only the field that changed, and the card patches and expects just that field', () => {
    const planned = planSettingsChange(base, { theme: 'dark' }, dirs);
    expect(planned).toMatchObject({ ok: true, changed: ['theme'] });
    if (!planned.ok) {
      return;
    }
    const { input, plan } = settingsCardOf('rev-1', base, planned);
    expect(input.settings).toEqual({
      patch: { theme: 'dark' },
      expected: { theme: 'system' },
      macOnly: [],
    });
    expect(plan).toEqual({
      revision: 'rev-1',
      patch: { theme: 'dark' },
      expected: { theme: 'system' },
    });
    expect(input.primary).toBe('Apply');
  });

  it('resolves a profile token to its folder, and shows the profile by name on the card', () => {
    const planned = planSettingsChange(
      base,
      {
        runConfigs: {
          update: [
            { id: 'run-1', configDir: configDirToken('/profiles/home') },
          ],
        },
      },
      dirs,
    );
    expect(planned.ok).toBe(true);
    if (!planned.ok) {
      return;
    }
    const { input } = settingsCardOf('rev-1', base, planned);
    const patch = input.settings?.patch as {
      runConfigs: { configDir: string }[];
    };
    expect(patch.runConfigs[0]?.configDir).toBe('/profiles/home');
    expect(input.changes?.[0]?.becomes).toBe('Atlas');
    expect(JSON.stringify(input.changes)).not.toContain('/profiles');
  });

  it('refuses a token that names no profile of the settings, with no card', () => {
    expect(
      planSettingsChange(
        base,
        {
          runConfigs: {
            update: [{ id: 'run-1', configDir: '<set:deadbeef>' }],
          },
        },
        dirs,
      ),
    ).toMatchObject({ ok: false, code: 'CONFIG_DIR_UNKNOWN' });
  });

  it('refuses a change that leaves every value as it is', () => {
    expect(planSettingsChange(base, { theme: 'system' }, dirs)).toMatchObject({
      ok: false,
      code: 'NOTHING_CHANGED',
    });
  });

  it('adds a fast action with a minted id, and refuses to remove an id that is not there', () => {
    const added = planSettingsChange(
      base,
      { fastActions: { add: [{ name: 'Ship', description: 'Open the PR' }] } },
      dirs,
    );
    expect(added.ok).toBe(true);
    if (added.ok) {
      expect(added.values.fastActions).toHaveLength(2);
      expect(added.values.fastActions[1]?.id).toMatch(/\S+/);
    }
    expect(
      planSettingsChange(base, { fastActions: { remove: ['nope'] } }, dirs),
    ).toMatchObject({ ok: false, code: 'UNKNOWN_ITEM' });
  });

  it('refuses a value the settings schema does not hold, before any card', () => {
    expect(
      planSettingsChange(base, { keptSessionIdleMinutes: 999 }, dirs),
    ).toMatchObject({ ok: false, code: 'INVALID_SETTINGS' });
  });

  it('names the macOnly field and the reflections notice when lessons turn to auto', () => {
    const planned = planSettingsChange(
      base,
      { lessons: { mode: 'auto' } } satisfies SettingsPatchInput,
      dirs,
    );
    expect(planned.ok).toBe(true);
    if (!planned.ok) {
      return;
    }
    const { input } = settingsCardOf('rev-1', base, planned);
    expect(input.settings?.macOnly).toEqual(['lessons']);
    expect(input.notices).toEqual([
      'Reflections run by themselves when a thread is archived, and each one spends agent time.',
    ]);
  });

  it('gives a run configuration that runs without asking its notice', () => {
    const planned = planSettingsChange(
      base,
      {
        runConfigs: {
          add: [
            {
              name: 'Nightly',
              cwd: '/work/nightly',
              target: 'claude',
              configDir: configDirToken('/profiles/home'),
              approval: 'auto',
            },
          ],
        },
      },
      dirs,
    );
    expect(planned.ok).toBe(true);
    if (!planned.ok) {
      return;
    }
    expect(settingsCardOf('rev-1', base, planned).input.notices).toEqual([
      'Nightly runs without asking',
    ]);
  });
});

describe('search by meaning and CLI profiles on the card', () => {
  it('turns search by meaning on as a Mac-only change, and warns that its model downloads', () => {
    const planned = planSettingsChange(
      base,
      { semanticSearch: { enabled: true } },
      dirs,
    );
    expect(planned.ok).toBe(true);
    if (!planned.ok) {
      return;
    }
    const { input, plan } = settingsCardOf('rev-1', base, planned);
    expect(input.settings?.macOnly).toEqual(['semanticSearch']);
    expect(input.settings?.patch).toMatchObject({
      semanticSearch: { enabled: true },
    });
    expect(plan).toMatchObject({
      patch: { semanticSearch: { enabled: true } },
    });
    expect(input.notices).toEqual([
      'Search by meaning downloads its search model on this Mac when it is switched on.',
    ]);
    expect(input.changes).toEqual([
      { label: 'Search by meaning', was: 'off', becomes: 'on', tag: 'changed' },
    ]);
  });

  it('names an added CLI profile by its name and its folder', () => {
    const planned = planSettingsChange(
      base,
      {
        configProfiles: {
          add: [
            {
              name: 'Scratch',
              agent: 'claude',
              dir: '/profiles/scratch',
              color: 'teal',
            },
          ],
        },
      },
      dirs,
    );
    expect(planned.ok).toBe(true);
    if (!planned.ok) {
      return;
    }
    const { input } = settingsCardOf('rev-1', base, planned);
    expect(input.changes?.[0]).toMatchObject({
      label: 'CLI profiles',
      was: 'Work, Home',
      becomes: 'Work, Home, Scratch (/profiles/scratch)',
    });
  });

  it('names a changed and a removed CLI profile by its name alone', () => {
    const renamed = planSettingsChange(
      base,
      { configProfiles: { update: [{ id: 'cp-2', name: 'Household' }] } },
      dirs,
    );
    const removed = planSettingsChange(
      base,
      { configProfiles: { remove: ['cp-2'] } },
      dirs,
    );
    expect(
      renamed.ok && settingsCardOf('rev-1', base, renamed).input.changes?.[0],
    ).toMatchObject({
      becomes: 'Work, Household',
    });
    expect(
      removed.ok && settingsCardOf('rev-1', base, removed).input.changes?.[0],
    ).toMatchObject({
      was: 'Work, Home',
      becomes: 'Work',
    });
  });
});

describe('agent view of the settings', () => {
  it('shows every profile folder as a token and never as a path', () => {
    const view = agentSettingsView(base, ['runConfigs', 'configProfiles']);
    const json = JSON.stringify(view);
    expect(json).not.toContain('/profiles/');
    expect(json).toContain(configDirToken('/profiles/work'));
    expect(json).toContain(configDirToken('/profiles/home'));
  });
});
